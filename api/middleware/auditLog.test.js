import assert from 'node:assert/strict';
import { test } from 'node:test';
import express from 'express';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { rangeFilter } from '../routes/auditLogs.js';
import { actionOf, auditBefore, auditLog, redact, subjectOf } from './auditLog.js';

test('đặt tên thao tác, bỏ qua lệnh xem và lệnh xem trước', () => {
    for (const [method, path, expected] of [
        ['POST', '/api/customers', 'Thêm khách hàng'],
        ['POST', '/api/customers/delete-secure', 'Xóa khách hàng'],
        ['POST', '/api/transactions', 'Thêm giao dịch'],
        ['POST', '/api/transactions/GD0001/image', 'Tải ảnh chứng từ'],
        ['POST', '/api/payments/void', 'Hủy lần trả tiền'],
        ['GET', '/api/backup/export', 'Tải file sao lưu'],
        ['GET', '/api/reports/KH001/pdf', 'Xuất PDF công nợ'],
        ['POST', '/api/audit-logs/delete-secure', 'Xóa nhật ký thao tác'],
        ['DELETE', '/api/moi', 'DELETE /moi'],
        ['POST', '/api/payments/void/preview', null],
        ['GET', '/api/customers', null],
        ['OPTIONS', '/api/customers', null],
    ]) assert.equal(actionOf(method, path), expected, `${method} ${path}`);
});

test('che mật khẩu, PIN, token ở mọi cấp; nội dung quá lớn chỉ ghi kích thước', () => {
    assert.deepEqual(
        redact({ username: 'a', password: 'x', pin: '1234', nested: [{ pin_hash: 'h', password_hash: 'h', refresh_token: 't', amount: 5 }] }),
        { username: 'a', password: '***', pin: '***', nested: [{ pin_hash: '***', password_hash: '***', refresh_token: '***', amount: 5 }] }
    );
    assert.deepEqual(redact('toàn bộ file sao lưu'), { bytes: Buffer.byteLength('toàn bộ file sao lưu') });
    assert.equal(redact({ a: 'x'.repeat(60_000) }).a, undefined);
});

test('đối tượng của thao tác gồm mã, tên, số tiền', () => {
    assert.equal(subjectOf({ name: 'Anh Hồng' }, null, { id: 'KH001', name: 'Anh Hồng' }), 'KH001 · Anh Hồng');
    assert.equal(subjectOf({ id: 'KH002', pin: '***' }, { customer: { id: 'KH002', name: 'Chị Lan' } }, { message: 'Đã xóa' }), 'KH002 · Chị Lan');
    assert.equal(subjectOf({ customer_id: 'KH001', amount: 2000000 }, null, { error: 'Sai PIN', code: 'INTERNAL_ERROR' }), 'KH001 · 2.000.000\u00a0đ');
    assert.equal(subjectOf({ ids: ['GD0001', 'GD0002'] }, [{ id: 'GD0001' }], { message: 'x' }), 'GD0001, GD0002');
    assert.equal(subjectOf(null, null, null), null);
});

test('khoảng cần xóa: chỉ nhận khoảng có sẵn, tính lùi từ hiện tại', () => {
    const hours = (range) => (Date.now() - rangeFilter(range).at.$gte.getTime()) / 3_600_000;
    for (const [range, expected] of [['hour', 1], ['day', 24], ['week', 168], ['month', 720]]) assert.equal(Math.round(hours(range)), expected);
    assert.deepEqual(rangeFilter('all'), {});
    for (const range of ['', 'nam', 'constructor', undefined, null]) assert.throws(() => rangeFilter(range), { statusCode: 400 });
});

/** Chạy một API nhỏ có audit log rồi trả về hàm gọi. */
async function startApp(t, uri) {
    process.env.JWT_SECRET = 'test';
    process.env.MONGODB_URI = uri;
    const app = express();
    app.use(auditLog, express.json());
    app.patch('/api/customers/:id', (req, res) => {
        auditBefore(req, { name: 'Cũ' });
        res.status(req.body.name ? 200 : 400).json({ name: req.body.name });
    });
    const server = app.listen(0);
    t.after(() => server.close());
    const token = jwt.sign({ id: 'u1', username: 'thu' }, 'test');
    return (body) => fetch(`http://127.0.0.1:${server.address().port}/api/customers/KH001`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(body),
    });
}

test('MongoDB hỏng thì thao tác vẫn hoàn tất', async (t) => {
    const call = await startApp(t, 'mongodb://127.0.0.1:1/x');
    const response = await call({ name: 'Mới' });
    assert.deepEqual([response.status, await response.json()], [200, { name: 'Mới' }]);
});

test('ghi người làm, dữ liệu trước và sau, cả thao tác bị từ chối', { skip: !process.env.MONGODB_TEST_URI }, async (t) => {
    const uri = `${process.env.MONGODB_TEST_URI}audit_test_${process.pid}`;
    const db = await mongoose.createConnection(uri).asPromise();
    t.after(async () => { await db.dropDatabase(); await mongoose.disconnect(); });
    const call = await startApp(t, uri);
    await call({ name: 'Mới', pin: '1234' });
    await call({});

    // Phản hồi chỉ được gửi sau khi log đã ghi xong, nên đọc được ngay
    const logs = await db.collection('audit_logs').find().sort({ at: 1 }).toArray();
    assert.deepEqual(logs.map((log) => [log.username, log.action, log.path, log.ok, log.status, log.request, log.before, log.result]), [
        ['thu', 'Sửa khách hàng', '/api/customers/KH001', true, 200, { name: 'Mới', pin: '***' }, { name: 'Cũ' }, { name: 'Mới' }],
        ['thu', 'Sửa khách hàng', '/api/customers/KH001', false, 400, {}, { name: 'Cũ' }, {}],
    ]);
});

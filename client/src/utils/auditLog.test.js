import assert from 'node:assert/strict';
import { test } from 'node:test';
import { auditContent, auditTime, deviceName, groupByDay, splitSubject } from './auditLog.js';

const NAMES = new Map([['KH001', 'Anh Hồng']]);
const rows = (log) => auditContent(log, NAMES).fields.map((f) => [f.label, f.before, f.after]);

test('giờ Việt Nam tới từng giây, gom theo ngày Việt Nam', () => {
    assert.deepEqual(auditTime('2026-12-24T17:05:09.000Z'), { day: '25/12/2026', time: '00:05:09' });
    const groups = groupByDay([{ at: '2026-12-24T17:05:09Z' }, { at: '2026-12-24T16:59:00Z' }, { at: '2026-12-24T01:00:00Z' }]);
    assert.deepEqual(groups.map((g) => [g.day, g.items.length]), [['25/12/2026', 1], ['24/12/2026', 2]]);
});

test('thao tác sửa chỉ hiện trường đã đổi, kể cả khi xóa trắng', () => {
    assert.deepEqual(rows({
        method: 'PATCH', path: '/api/transactions/GD0001',
        before: { amount: 3000000, transaction_date: '2026-03-10T00:00:00.000Z', content: 'Phân' },
        request: { amount: 3500000, transaction_date: '2026-03-10', content: '' },
    }), [['Số tiền', '3.000.000 ₫', '3.500.000 ₫'], ['Nội dung', 'Phân', '']]);
    assert.deepEqual(rows({ method: 'PATCH', path: '/api/users/1', before: { role: 'SALE' }, request: { role: 'SALE', password: '***' } }), [['Mật khẩu', undefined, 'Đã đặt mới']]);
});

test('thêm và trả tiền: bỏ ô trống, PIN, token; có tên khách và kết quả', () => {
    assert.deepEqual(rows({ method: 'POST', path: '/api/customers', request: { name: 'dev', contact_info: '' }, result: { id: 'KH062' } }), [['Tên', undefined, 'dev']]);
    assert.deepEqual(rows({ method: 'POST', path: '/api/payments', before: { debt_before: 5 }, request: { customer_id: 'KH001', amount: 700000, pin: '***', token: '***' }, result: { interest_paid: 200000, principal_paid: 500000 } }), [
        ['Khách hàng', undefined, 'Anh Hồng (KH001)'], ['Số tiền', undefined, '700.000 ₫'], ['Trừ lãi', undefined, '200.000 ₫'], ['Trừ gốc', undefined, '500.000 ₫'],
    ]);
    assert.deepEqual(rows({ method: 'POST', path: '/api/auth/login', request: { username: 'a', password: '***' } }), []);
});

test('thao tác xóa liệt kê những gì đã mất', () => {
    const { fields, removed } = auditContent({
        method: 'POST', path: '/api/customers/delete-secure', request: { id: 'KH002', pin: '***' },
        before: { customer: { id: 'KH002', name: 'Chị Lan' }, transactions: [{ _id: 'x', id: 'GD0001', content: 'Phân', amount: 100000, transaction_date: '2026-01-02T00:00:00.000Z' }] },
    });
    assert.deepEqual(fields.map((f) => f.after), ['KH002', 'Chị Lan']);
    assert.deepEqual(removed, [{ id: 'x', title: 'Phân', note: '02/01/2026', value: '100.000 ₫' }]);
    assert.deepEqual(auditContent(undefined).fields, []);
});

test('thiết bị và đối tượng dễ đọc', () => {
    assert.equal(deviceName('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36'), 'Chrome trên Windows');
    assert.equal(deviceName('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605 Version/18.0 Mobile/15E148 Safari/604.1'), 'Safari trên iPhone');
    assert.equal(deviceName('Mozilla/5.0 (Linux; Android 14; A05; wv) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36'), 'App Android');
    assert.equal(deviceName('node'), 'Thiết bị không rõ');
    assert.deepEqual(splitSubject('KH001 · 300.000 đ', NAMES), { code: 'KH001', text: 'Anh Hồng · 300.000 đ' });
    assert.deepEqual(splitSubject('GD0006 · Phân NPK · 2.500.000 đ', NAMES), { code: 'GD0006', text: 'Phân NPK · 2.500.000 đ' });
    assert.deepEqual(splitSubject(null), { code: null, text: '' });
});

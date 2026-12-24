/**
 * Cùng một bộ test cho mọi nguồn dữ liệu, để D1 cư xử giống MongoDB.
 * MongoDB chỉ chạy khi có MONGODB_TEST_URI trỏ vào máy này; dữ liệu trong database đó bị xóa.
 */
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import mongoose from 'mongoose';
import { moneyLock } from '../middleware/moneyLock.js';
import { getNextIds } from '../utils/counter.js';
import { createErrorResponse } from '../utils/errors.js';
import { getCurrentWorkingYear, listAvailableWorkingYears, setCurrentWorkingYear } from '../utils/workingYear.js';
import { useFakeD1 } from './d1TestDb.js';
import * as models from './models.js';
import { deleteTogether, restoreTogether, saveTogether } from './writeTogether.js';

const { getAppSettingsModel, getCounterModel, getCustomerModel, getInterestConfigModel, getLockModel, getPaymentModel, getSystemNotificationModel, getTransactionModel, getUserModel } = models;
const day = (text) => new Date(`${text}T00:00:00.000Z`);
const json = (value) => JSON.parse(JSON.stringify(value));

const tx = (over = {}) => ({ id: 'GD0001', working_year: 2026, customer_id: 'KH001', type: 'PHAN', amount: 5100000, content: 'Phân NPK', transaction_date: day('2026-01-05'), interest_rate_snapshot: 1.5, ...over });
const line = { transaction_id: 'GD0001', content: 'Phân NPK', transaction_date: day('2026-01-05'), rate: 1.5, months: 2, months_since: 2, since: null, interest_carried: 0, principal_before: 5100000, interest_before: 153000, interest_paid: 153000, principal_paid: 47000, principal_after: 5053000, interest_after: 0, closed: false };
const payment = (over = {}) => ({ _id: 'TT2026-0001', working_year: 2026, customer_id: 'KH001', amount: 200000, payment_date: day('2026-03-05'), interest_paid: 153000, principal_paid: 47000, total_before: 5253000, total_after: 5053000, lines: [line], ...over });

/** Giữ sẵn khóa ghi tiền dưới tên 'toi'. */
const holdLock = (owner = 'toi') => getLockModel().create({ _id: 'money', owner, expires_at: day('2099-01-01') });
const PAID = { status: 'PAID', closed_at: day('2026-04-01'), final_interest: 10, final_months: 1, final_total: 20 };

/** Chạy moneyLock như Express, trả về hàm gửi phản hồi để nhả khóa. */
const acquire = () => new Promise((resolve, reject) => {
    let sent;
    const res = { json: (body) => sent(body) };
    moneyLock({}, res, (error) => (error ? reject(error) : resolve(() => new Promise((done) => { sent = done; res.json({}); }))));
});

function contract(clear) {
    beforeEach(clear);

    test('đọc lại đúng kiểu dữ liệu, gồm ngày và boolean trong bảng phân bổ', async () => {
        await getTransactionModel().create(tx());
        await getPaymentModel().create(payment());
        const saved = await getTransactionModel().findOne({ id: 'GD0001', working_year: 2026 }).lean();
        assert.deepEqual([saved.amount, saved.interest_rate_snapshot, saved.status, saved.closed_at], [5100000, 1.5, 'OPEN', null]);
        assert.ok(saved.transaction_date instanceof Date);
        assert.equal(saved.carried_lines, undefined);

        const log = await getPaymentModel().findOne({ _id: 'TT2026-0001' }).lean();
        assert.deepEqual(log.lines, [line]);
        assert.deepEqual([log.note, log.revisions, log.voided_at], ['', [], null]);
        assert.ok(log.order_at instanceof Date);
    });

    test('sửa bảng phân bổ và lưu lịch sử thay đổi', async () => {
        await getPaymentModel().create(payment());
        const doc = await getPaymentModel().findOne({ _id: 'TT2026-0001' });
        const revision = { interest_paid: 153000, principal_paid: 47000, total_before: 5253000, total_after: 5053000, lines: [line], replaced_at: day('2026-04-01'), replaced_by: 'admin', cause: 'recalc' };
        await Object.assign(doc, { lines: [{ ...line, principal_paid: 40000 }], revisions: [revision] }).save();
        const saved = await getPaymentModel().findOne({ _id: 'TT2026-0001' }).lean();
        assert.equal(saved.lines[0].principal_paid, 40000);
        assert.deepEqual(saved.revisions, [revision]);
        assert.equal(saved.amount, 200000);
    });

    test('save chỉ ghi trường đã đổi, không đè thay đổi của người khác', async () => {
        await getTransactionModel().create(tx());
        const mine = await getTransactionModel().findOne({ id: 'GD0001' });
        const other = await getTransactionModel().findOne({ id: 'GD0001' });
        other.status = 'PAID';
        await other.save();
        mine.content = '  Phân mới';
        await mine.save();
        await mine.save();
        const saved = await getTransactionModel().findOne({ id: 'GD0001' }).lean();
        assert.deepEqual([saved.status, saved.content], ['PAID', '  Phân mới']);
    });

    test('kiểm tra dữ liệu, cắt khoảng trắng, mốc thời gian và giá trị mặc định', async () => {
        const Customer = getCustomerModel();
        const customer = await new Customer({ id: 'KH001', name: '  Anh Hồng ' }).save();
        assert.equal(customer.name, 'Anh Hồng');
        assert.deepEqual(json(customer).contact_info, null);
        await assert.rejects(new Customer({ id: 'KH002' }).save(), { name: 'ValidationError' });
        await assert.rejects(getTransactionModel().create(tx({ status: 'SAI' })), { name: 'ValidationError' });

        const note = await getSystemNotificationModel().create({ title: 'Bảo trì', message: 'Tối nay' });
        const found = await getSystemNotificationModel().findById(String(note._id));
        assert.equal(found.is_active, true);
        assert.ok(found.createdAt instanceof Date);
        await new Promise((resolve) => { setTimeout(resolve, 5); });
        found.is_active = false;
        await found.save();
        const saved = await getSystemNotificationModel().findById(String(note._id)).lean();
        assert.equal(saved.is_active, false);
        assert.ok(saved.updatedAt > saved.createdAt);
    });

    test('lưu một document đã bị xóa thì báo lỗi', async () => {
        await getTransactionModel().create(tx());
        const doc = await getTransactionModel().findOne({ id: 'GD0001' });
        assert.equal((await getTransactionModel().deleteOne({ id: 'GD0001' })).deletedCount, 1);
        doc.content = 'x';
        await assert.rejects(doc.save());
    });

    test('điều kiện lọc và sắp xếp', async () => {
        const Transaction = getTransactionModel();
        await Transaction.insertMany([
            tx({ id: 'A', transaction_date: day('2026-02-01'), status: 'PAID' }),
            tx({ id: 'B', transaction_date: day('2026-01-01'), customer_id: 'KH002' }),
            tx({ id: 'C', transaction_date: day('2026-03-01'), carried_from: '2025/GD1' }),
            tx({ id: 'D', working_year: 2025 }),
        ]);
        const ids = async (filter, sort = { transaction_date: 1 }) => (await Transaction.find(filter).sort(sort).lean()).map((row) => row.id);
        assert.deepEqual(await ids({ working_year: 2026 }), ['B', 'A', 'C']);
        assert.deepEqual(await ids({ working_year: 2026 }, { transaction_date: -1 }), ['C', 'A', 'B']);
        assert.deepEqual(await ids({ transaction_date: { $gte: day('2026-01-01'), $lte: day('2026-02-01') }, working_year: 2026 }), ['B', 'A']);
        assert.deepEqual(await ids({ working_year: 2026, $or: [{ id: { $in: ['A', 'D'] } }, { _id: { $in: ['A', 'D'] } }] }), ['A']);
        assert.deepEqual(await ids({ working_year: 2026, carried_from: null }), ['B', 'A']);
        assert.deepEqual(await ids({ id: { $in: [] } }), []);
        assert.deepEqual((await ids({ id: { $in: Array.from({ length: 500 }, (_, i) => `X${i}`).concat('A') } })), ['A']);
        assert.deepEqual((await Transaction.distinct('working_year')).sort(), [2025, 2026]);
        assert.equal(await Transaction.findOne({ id: 'Z' }), null);
        assert.equal((await Transaction.deleteMany({ $or: [{ id: 'A' }, { customer_id: 'KH002' }] })).deletedCount, 2);
    });

    test('thông báo đang hiệu lực: kết hợp $and, $or và chọn trường', async () => {
        const Notification = getSystemNotificationModel();
        await Notification.create({ title: 'Đang bật', message: 'm', starts_at: day('2020-01-01') });
        await Notification.create({ title: 'Đã tắt', message: 'm', is_active: false });
        await Notification.create({ title: 'Hết hạn', message: 'm', ends_at: day('2020-01-01') });
        const rows = await Notification.find(Notification.activeFilter()).sort({ level: 1, createdAt: -1 }).select('title level').lean();
        assert.deepEqual(rows.map((row) => Object.keys(row).sort()), [['_id', 'level', 'title']]);
        assert.equal(rows[0].title, 'Đang bật');
    });

    test('danh sách người dùng không lộ mật khẩu, tài khoản vẫn đăng nhập được', async () => {
        const User = getUserModel();
        await new User({ username: 'thu', password_hash: await User.hashPassword('mat-khau-thu'), role: 'SALE' }).save();
        const [listed] = json(await User.find().select('username display_name role legacy_password').sort({ username: 1 }));
        assert.deepEqual(Object.keys(listed).sort(), ['_id', 'display_name', 'legacy_password', 'role', 'username']);
        const user = await User.findById(listed._id);
        assert.equal(await user.comparePassword('mat-khau-thu'), true);
        assert.equal(await user.comparePassword('sai'), false);
    });

    test('trùng mã báo lỗi 11000 và trả câu báo lỗi đúng', async () => {
        await getTransactionModel().create(tx({ carried_from: '2025/GD1' }));
        await assert.rejects(getTransactionModel().create(tx()), { code: 11000 });
        await assert.rejects(getTransactionModel().create(tx({ id: 'GD2', carried_from: '2025/GD1' })), { code: 11000 });
        await getTransactionModel().create(tx({ working_year: 2027 }));
        await getInterestConfigModel().create({ code: 'A', name: 'a', rate_per_month: 1.5 });
        const error = await getInterestConfigModel().create({ code: 'A', name: 'b', rate_per_month: 2 }).catch((e) => e);
        assert.deepEqual([createErrorResponse(error).status, createErrorResponse(error).error], [400, 'Mã đã tồn tại']);
    });

    test('năm làm việc và thông tin hệ thống', async () => {
        assert.equal(await getCurrentWorkingYear(), 2025);
        assert.equal(await setCurrentWorkingYear(2026, 'admin'), 2026);
        const info = { name: 'FastAccounting', updated_at: '2026-12-18', summary: [{ items: [] }] };
        await getAppSettingsModel().findOneAndUpdate({ _id: 'default' }, { $set: { app_info: info } }, { upsert: true, new: true });
        assert.deepEqual((await getAppSettingsModel().findById('default').lean()).app_info, info);
        await getTransactionModel().create(tx({ working_year: 2024 }));
        assert.deepEqual(await listAvailableWorkingYears(), [2026, 2025, 2024]);
    });

    test('cấp mã cùng lúc không trùng, năm mới nối theo bộ đếm cũ', async () => {
        await getCounterModel().create({ code: 'transaction', seq: 40 });
        const groups = await Promise.all(Array.from({ length: 10 }, () => getNextIds('transaction', 2026, 3)));
        const ids = groups.flat().sort();
        assert.equal(new Set(ids).size, 30);
        assert.deepEqual([ids[0], ids[29]], ['GD0041', 'GD0070']);
        assert.deepEqual(await getNextIds('payment', 2026, 1), ['TT2026-0001']);
        assert.deepEqual(await getNextIds('customer', null, 1), ['KH001']);
    });

    test('khóa ghi tiền: mỗi lúc một người giữ, nhả ra thì người sau vào', async () => {
        let holders = 0;
        let most = 0;
        await Promise.all(Array.from({ length: 4 }, async () => {
            const release = await acquire();
            holders += 1;
            most = Math.max(most, holders);
            await new Promise((resolve) => { setTimeout(resolve, 20); });
            holders -= 1;
            await release();
        }));
        assert.equal(most, 1);
        assert.equal(await getLockModel().findOne({ _id: 'money' }), null);
    });

    test('khóa ghi tiền bị bỏ quên thì hết hạn, người giữ cũ không nhả được khóa của người mới', async () => {
        await getLockModel().create({ _id: 'money', owner: 'may-chu-da-tat', expires_at: new Date(Date.now() - 1000) });
        const release = await acquire();
        assert.equal((await getLockModel().deleteOne({ _id: 'money', owner: 'may-chu-da-tat' })).deletedCount, 0);
        await release();
        assert.equal(await getLockModel().findOne({ _id: 'money' }), null);
    });

    test('ghi chung: sửa nhiều khoản và tạo lần trả', async () => {
        await holdLock();
        await getTransactionModel().insertMany([tx({ id: 'A' }), tx({ id: 'B' })]);
        const docs = await getTransactionModel().find();
        await saveTogether([...docs.map((doc) => ({ doc, set: PAID })), { doc: new (getPaymentModel())(payment()) }], 'toi');
        assert.deepEqual((await getTransactionModel().find().lean()).map((row) => [row.status, row.final_total]), [['PAID', 20], ['PAID', 20]]);
        assert.equal((await getPaymentModel().find()).length, 1);
        // Lưu tiếp cùng document sau khi ghi chung vẫn chỉ sửa, không tạo mới
        docs[0].content = 'mới';
        await docs[0].save();
        assert.equal((await getTransactionModel().find()).length, 2);
    });

    test('ghi chung lỗi ở bản ghi cuối thì mọi khoản trở về như trước', async () => {
        await holdLock();
        await getTransactionModel().insertMany([tx({ id: 'A' }), tx({ id: 'B' })]);
        await getPaymentModel().create(payment());
        const before = json(await getTransactionModel().find().lean());
        const writes = (await getTransactionModel().find()).map((doc) => ({ doc, set: PAID }));
        await assert.rejects(saveTogether([...writes, { doc: new (getPaymentModel())(payment()) }], 'toi'), { code: 11000 });
        assert.deepEqual(json(await getTransactionModel().find().lean()), before);
        assert.equal((await getPaymentModel().find()).length, 1);
    });

    test('xóa chung trả về số bản ghi của từng bảng', async () => {
        await holdLock();
        await getTransactionModel().insertMany([tx({ id: 'A' }), tx({ id: 'B' }), tx({ id: 'C', customer_id: 'KH002' })]);
        const counts = await deleteTogether([
            { model: getTransactionModel(), filter: { customer_id: { $in: ['KH001'] } } },
            { model: getPaymentModel(), filter: { customer_id: 'KH001' } },
        ], 'toi');
        assert.deepEqual(counts, [2, 0]);
        assert.equal((await getTransactionModel().find()).length, 1);
    });

    test('khôi phục: ghi đè cả bản ghi, đọc được ObjectId và trường của bản sao lưu cũ', async () => {
        await holdLock();
        await getTransactionModel().create(tx({ _id: 'GD0001', id: 'GD0001', ...PAID, content: 'cũ' }));
        const userId = new mongoose.Types.ObjectId();
        const old = { _id: 'GD0001', customer_id: 'KH001', type: 'NO', amount: 500, content: '', transaction_date: day('2025-03-01'), interest_rate_snapshot: 1.5, status: 'OPEN', closed_at: null };
        const op = (replacement) => ({ replaceOne: { filter: { _id: replacement._id }, replacement, upsert: true } });
        await restoreTogether([
            { model: getTransactionModel(), ops: [op(old)] },
            { model: getUserModel(), ops: [op({ _id: userId, username: 'cu', password_hash: 'x', pin_hash: 'y', role: 'ADMIN', session_token: 'bỏ' })] },
        ], 'toi');
        const row = await getTransactionModel().findOne({ _id: 'GD0001' }).lean();
        assert.deepEqual([row.amount, row.status, row.closed_at, row.final_total ?? null, row.content ?? ''], [500, 'OPEN', null, null, '']);
        assert.equal(new Date(row.transaction_date).toISOString(), '2025-03-01T00:00:00.000Z');
        assert.equal(String((await getUserModel().findOne({ username: 'cu' }))._id), String(userId));

        // Bản sao lưu lấy từ D1 có _id dạng chuỗi, nạp lại không được sinh thêm người dùng
        await restoreTogether([{ model: getUserModel(), ops: [op({ _id: String(userId), username: 'cu', password_hash: 'x', pin_hash: 'y', role: 'SALE' })] }], 'toi');
        assert.deepEqual((await getUserModel().find().lean()).map((user) => user.role), ['SALE']);

        await restoreTogether([{ model: getTransactionModel(), ops: [op({ ...old, _id: 'GD0009' })] }], 'toi', { drop: true });
        assert.deepEqual((await getTransactionModel().find().lean()).map((doc) => doc._id), ['GD0009']);
    });
}

describe('D1', () => {
    let sqlite;
    before(() => { sqlite = useFakeD1(); });
    contract(() => {
        for (const { name } of sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all()) sqlite.exec(`DELETE FROM ${name}`);
    });

    test('cột trong migration khớp với schema Mongoose', () => {
        for (const [name, getModel] of Object.entries(models).filter(([key]) => /^get\w+Model$/.test(key))) {
            process.env.DATA_STORE = 'mongo';
            const { schema } = getModel();
            process.env.DATA_STORE = 'd1';
            const columns = sqlite.prepare(`PRAGMA table_info(${schema.options.collection})`).all().map((column) => column.name);
            assert.deepEqual(columns.sort(), Object.keys(schema.paths).filter((path) => path !== '__v').sort(), name);
        }
    });

    test('ghi nhiều bản ghi mà lỗi một bản thì không ghi bản nào', async () => {
        await assert.rejects(getTransactionModel().insertMany([tx({ id: 'A' }), tx({ id: 'A' })]), { code: 11000 });
        assert.equal((await getTransactionModel().find()).length, 0);
    });

    test('mất khóa ghi tiền thì không ghi, không xóa gì', async () => {
        await holdLock('nguoi-khac');
        await getTransactionModel().create(tx());
        const [doc] = await getTransactionModel().find();
        for (const owner of ['toi', undefined]) {
            await assert.rejects(saveTogether([{ doc, set: PAID }], owner), { statusCode: 409 });
            await assert.rejects(deleteTogether([{ model: getTransactionModel(), filter: { id: 'GD0001' } }], owner), { statusCode: 409 });
        }
        assert.equal((await getTransactionModel().findOne({ id: 'GD0001' }).lean()).status, 'OPEN');
    });

    test('một khoản đã bị xóa thì các khoản khác cũng không được ghi', async () => {
        await holdLock();
        await getTransactionModel().insertMany([tx({ id: 'A' }), tx({ id: 'B' })]);
        const docs = await getTransactionModel().find();
        await getTransactionModel().deleteOne({ id: 'B' });
        await assert.rejects(saveTogether(docs.map((doc) => ({ doc, set: PAID })), 'toi'), { statusCode: 409 });
        assert.equal((await getTransactionModel().findOne({ id: 'A' }).lean()).status, 'OPEN');
        assert.equal(sqlite.prepare('SELECT count(*) AS n FROM lock_guard').get().n, 0);
    });

    test('khôi phục lỗi một bản ghi thì mọi bảng giữ nguyên, kể cả khi xóa trước', async () => {
        await holdLock();
        await getTransactionModel().insertMany([tx({ id: 'A' }), tx({ id: 'B' })]);
        const before = json(await getTransactionModel().find().lean());
        const op = (replacement) => ({ replaceOne: { replacement } });
        const model = getTransactionModel();
        const good = { ...tx({ id: 'C' }), _id: 'C' };
        await assert.rejects(restoreTogether([{ model, ops: [op(good), op({ ...good, _id: 'D' })] }], 'toi', { drop: true }), { code: 11000 });
        await assert.rejects(restoreTogether([{ model, ops: [op({ ...good, la: 1 })] }], 'toi', { drop: true }), /la/);
        await assert.rejects(restoreTogether([{ model, ops: [op(good)] }], 'nguoi-khac', { drop: true }), { statusCode: 409 });
        assert.deepEqual(json(await model.find().lean()), before);
    });

    test('từ chối toán tử, cột lạ và điều kiện thiếu giá trị thay vì bỏ qua', async () => {
        const Customer = getCustomerModel();
        await Customer.create({ name: 'Không có mã' });
        await assert.rejects(Customer.find({ name: { $regex: 'a' } }).lean().exec(), /Unsupported operator/);
        await assert.rejects(Customer.find({ la: 1 }).lean().exec(), /Unknown column/);
        assert.equal((await Customer.deleteMany({ id: undefined })).deletedCount, 0);
    });

    test('cổng D1 lỗi thì không lộ chi tiết ra ngoài', async () => {
        const { fetch } = globalThis;
        globalThis.fetch = () => Promise.reject(new TypeError('fetch failed'));
        const error = await getCustomerModel().find().lean().exec().catch((e) => e);
        globalThis.fetch = fetch;
        assert.deepEqual([createErrorResponse(error).status, createErrorResponse(error).error], [500, 'Database error']);
    });
});

const mongoUri = process.env.MONGODB_TEST_URI;
describe('MongoDB', { skip: !mongoUri && 'chưa đặt MONGODB_TEST_URI' }, () => {
    before(async () => {
        assert.match(mongoUri, /^mongodb:\/\/127\.0\.0\.1[:/]/, 'MONGODB_TEST_URI phải là máy này vì dữ liệu sẽ bị xóa');
        process.env.DATA_STORE = 'mongo';
        await mongoose.connect(mongoUri, { dbName: 'fastaccounting_test' });
        // Hai bảng cấu hình khai báo thừa index trên _id nên MongoDB từ chối với mã 197
        await Promise.all(Object.values(mongoose.models).map((model) => model.createIndexes().catch((error) => { if (error.code !== 197) throw error; })));
    });
    after(() => mongoose.disconnect());
    contract(() => Promise.all(Object.values(mongoose.models).map((model) => model.deleteMany({}))));
});

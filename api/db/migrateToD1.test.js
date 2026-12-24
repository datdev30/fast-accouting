import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import mongoose from 'mongoose';
import { useFakeD1 } from './d1TestDb.js';
import { changedTables, copyToD1, copyToMongo, MIGRATE_COLLECTIONS, readTables, rehearse, verifyCopy } from './migrateToD1.js';

const day = (text) => new Date(`${text}T00:00:00.000Z`);
let sqlite;
beforeEach(() => { sqlite = useFakeD1(); });

/** Dữ liệu như MongoDB trả ra: _id lẫn ObjectId và chuỗi, có bản ghi thiếu trường của phiên bản mới. */
function source() {
    const line = { transaction_id: 'GD0002', content: 'Vay', transaction_date: day('2026-01-05'), rate: 1.5, months: 2, months_since: 2, since: null, interest_carried: 0, principal_before: 1000000, interest_before: 30000, interest_paid: 30000, principal_paid: 70000, principal_after: 930000, interest_after: 0, closed: false };
    return {
        ...Object.fromEntries(Object.keys(MIGRATE_COLLECTIONS).map((name) => [name, []])),
        customers: [{ _id: 'KH001', name: 'Khách cũ', working_year: 2025 }, { _id: new mongoose.Types.ObjectId(), id: 'KH002', name: 'Khách mới', __v: 0 }],
        transactions: [
            { _id: 'GD0001', working_year: 2025, customer_id: 'KH001', type: 'NO', amount: 500000, content: 'Phân', transaction_date: day('2025-03-01'), interest_rate_snapshot: 1.5, status: 'PAID', closed_at: day('2025-06-01'), final_interest: 22500, final_months: 3, final_total: 522500 },
            { _id: new mongoose.Types.ObjectId(), id: 'GD0002', working_year: 2026, customer_id: 'KH002', type: 'VAY', amount: 1000000, content: 'Vay', transaction_date: day('2026-01-05'), interest_rate_snapshot: 1.5, status: 'OPEN' },
        ],
        payments: [{ _id: 'TT2026-0001', working_year: 2026, customer_id: 'KH002', amount: 100000, payment_date: day('2026-03-05'), order_at: day('2026-03-05'), interest_paid: 30000, principal_paid: 70000, total_before: 1030000, total_after: 930000, lines: [line], voided_at: null }],
        users: [{ _id: new mongoose.Types.ObjectId(), username: 'admin', password_hash: 'x', pin_hash: 'y', role: 'ADMIN', session_token: 'cũ' }],
    };
}

test('chuyển thử rồi chuyển thật: mọi trường và công nợ khớp', async () => {
    const data = source();
    assert.deepEqual(await rehearse(data), []);
    assert.equal(sqlite.prepare('SELECT count(*) AS n FROM users').get().n, 0);
    await copyToD1(data);
    assert.deepEqual(await verifyCopy(data), []);
    await assert.rejects(copyToD1(data), /đã có dữ liệu/);
});

test('đối chiếu phát hiện lệch một đồng, thiếu và thừa bản ghi', async () => {
    const data = source();
    await copyToD1(data);
    sqlite.exec(`UPDATE transactions SET amount = amount + 1 WHERE id = 'GD0002'; DELETE FROM users;`);
    sqlite.exec(`UPDATE payments SET lines = replace(lines, '"closed":false', '"closed":true')`);
    const problems = (await verifyCopy(data)).join('\n');
    for (const pattern of [/lệch trường "amount"/, /lệch trường "lines"/, /Công nợ lệch: 2026\/KH002/, /users: nguồn có 1 bản ghi, đích có 0/]) assert.match(problems, pattern);
    assert.doesNotMatch(problems, /2025\/KH001/);
});

test('chuyển thử liệt kê hết lỗi của dữ liệu nguồn trong một lần', async () => {
    const data = source();
    const [old, recent] = data.transactions;
    Object.assign(old, { la: 1, amount: '500000', working_year: undefined });
    data.transactions.push({ ...recent, _id: 'khac' }, { ...recent, _id: 'mat-khach', id: 'GD0003', customer_id: 'KH999' }, { ...recent, _id: 'thieu', id: 'GD0004', content: undefined });
    data.customers.push({ ...data.customers[1], _id: String(data.customers[1]._id), id: 'KH003' });
    const problems = (await rehearse(data)).join('\n');
    for (const pattern of [/trường lạ "la"/, /sai kiểu ở "amount"/, /thiếu năm làm việc/, /khac: .*UNIQUE/, /mat-khach: không tìm thấy khách/, /thieu: .*NOT NULL/, /trùng _id/]) assert.match(problems, pattern);
});

test('biết khi MongoDB có người ghi trong lúc chuyển', async () => {
    const before = source();
    const after = structuredClone({ ...before, customers: [], users: [] });
    assert.deepEqual(changedTables(before, { ...before, transactions: [...before.transactions].reverse() }), []);
    assert.deepEqual(changedTables(before, { ...before, users: after.users }), ['users']);
    assert.equal((await readTables()).customers.length, 0);
});

const uri = process.env.MONGODB_TEST_URI;
test('chuyển ngược về database MongoDB mới, giữ đúng dữ liệu, kiểu _id và index', { skip: !uri }, async () => {
    assert.equal(new URL(uri).hostname, '127.0.0.1');
    const data = source();
    await copyToD1(data);
    const rows = await readTables();
    await mongoose.connect(uri, { dbName: 'fastaccounting_reverse_test', autoIndex: false, autoCreate: false });
    try {
        await mongoose.connection.dropDatabase();
        process.env.DATA_STORE = 'mongo';
        await copyToMongo(rows);
        assert.deepEqual(await verifyCopy(rows), []);
        assert.deepEqual(await verifyCopy(data), []);
        const [user] = await mongoose.connection.db.collection('users').find().toArray();
        assert.ok(user._id instanceof mongoose.Types.ObjectId);
        const indexes = await mongoose.connection.db.collection('transactions').indexes();
        assert.ok(indexes.some((index) => index.unique && index.key.carried_from));
        await assert.rejects(copyToMongo(rows), /đã có dữ liệu/);
    } finally {
        await mongoose.connection.dropDatabase();
        await mongoose.disconnect();
    }
});

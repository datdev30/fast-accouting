import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { getPlatformProxy } from 'wrangler';
import worker from './src/index.js';

const SECRET = 'test-secret-only-for-local-0123456789';
const insertCustomer = (id) => ({ sql: 'INSERT INTO customers (_id, id, name) VALUES (?, ?, ?)', params: [id, id, 'Khách thử'] });
const guard = (owner) => ({ sql: "INSERT INTO lock_guard SELECT EXISTS (SELECT 1 FROM locks WHERE _id = 'money' AND owner = ?)", params: [owner] });
const clearGuard = { sql: 'DELETE FROM lock_guard' };

let proxy;
let env;

before(async () => {
    proxy = await getPlatformProxy({ persist: false });
    env = { DB: proxy.env.DB, GATEWAY_SECRET: SECRET };
    const schema = readFileSync(new URL('./migrations/0001_init.sql', import.meta.url), 'utf8').replace(/^--.*$/gm, '');
    await env.DB.batch(schema.split(';').map((s) => s.trim()).filter(Boolean).map((s) => env.DB.prepare(s)));
});
after(() => proxy?.dispose());

async function call(body, { auth = `Bearer ${SECRET}`, path = '/batch', method = 'POST', using = env } = {}) {
    const init = { method, headers: auth ? { Authorization: auth } : {} };
    if (method === 'POST') init.body = typeof body === 'string' ? body : JSON.stringify(body);
    const response = await worker.fetch(new Request(`http://gateway${path}`, init), using);
    return { status: response.status, body: await response.json() };
}
const countCustomers = async () => (await call([{ sql: 'SELECT count(*) AS n FROM customers' }])).body[0].rows[0].n;

test('từ chối khi thiếu khóa, sai khóa hoặc Worker chưa đặt khóa', async () => {
    const query = [{ sql: 'SELECT 1' }];
    assert.equal((await call(query, { auth: null })).status, 401);
    assert.equal((await call(query, { auth: 'Bearer sai' })).status, 401);
    assert.equal((await call(query, { auth: 'Bearer undefined', using: { DB: env.DB } })).status, 401);
    assert.equal((await call(query, { auth: 'Bearer ', using: { DB: env.DB, GATEWAY_SECRET: '' } })).status, 401);
});

test('từ chối đường dẫn và nội dung sai dạng', async () => {
    assert.equal((await call(null, { method: 'GET' })).status, 404);
    assert.equal((await call([{ sql: 'SELECT 1' }], { path: '/' })).status, 404);
    for (const body of ['{hong', [], {}, [null], [{ sql: '' }], [{ sql: 'SELECT 1', params: 'x' }]]) {
        assert.equal((await call(body)).status, 400);
    }
});

test('ghi và đọc lại đúng dữ liệu', async () => {
    const { status, body } = await call([insertCustomer('KH001'), { sql: 'SELECT id, name, contact_info FROM customers WHERE id = ?', params: ['KH001'] }]);
    assert.equal(status, 200);
    assert.equal(body[0].changes, 1);
    assert.deepEqual(body[1].rows, [{ id: 'KH001', name: 'Khách thử', contact_info: null }]);
});

test('một câu lỗi thì cả batch không ghi gì', async () => {
    const before = await countCustomers();
    const { status, body } = await call([insertCustomer('KH002'), insertCustomer('KH001')]);
    assert.equal(status, 422);
    assert.match(body.error, /UNIQUE constraint failed: customers\./);
    assert.equal(await countCustomers(), before);
});

test('mất khóa ghi tiền thì batch bị hủy, còn khóa thì ghi được', async () => {
    await call([{ sql: "INSERT INTO locks VALUES ('money', 'B', '2099-01-01T00:00:00.000Z')" }]);
    const before = await countCustomers();
    assert.match((await call([guard('A'), insertCustomer('KH003'), clearGuard])).body.error, /CHECK constraint failed/);
    assert.equal(await countCustomers(), before);
    assert.equal((await call([guard('B'), insertCustomer('KH003'), clearGuard])).status, 200);
    assert.equal(await countCustomers(), before + 1);
});

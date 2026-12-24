import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { blockWrites } from './readOnly.js';

afterEach(() => { delete process.env.READ_ONLY; });

/** Mã lỗi trả về, undefined nếu được đi tiếp. */
const run = (method, path) => {
    let result;
    blockWrites({ method, path }, {}, (error) => { result = error?.code; });
    return result;
};

test('chỉ đọc: chặn mọi lệnh ghi, vẫn xem và đăng nhập được', () => {
    process.env.READ_ONLY = '1';
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) assert.equal(run(method, '/api/customers'), 'READ_ONLY_MODE');
    assert.equal(run('POST', '/api/auth/register'), 'READ_ONLY_MODE');
    assert.equal(run('PUT', '/api/auth/login'), 'READ_ONLY_MODE');
    for (const [method, path] of [['GET', '/api/customers'], ['OPTIONS', '/api/customers'], ['POST', '/api/auth/login']]) assert.equal(run(method, path), undefined);
});

test('không đặt READ_ONLY, hoặc đặt 0 / false, thì ghi bình thường', () => {
    for (const value of [undefined, '', '0', 'false']) {
        if (value === undefined) delete process.env.READ_ONLY;
        else process.env.READ_ONLY = value;
        assert.equal(run('POST', '/api/customers'), undefined);
    }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { planRestore } from './restore.js';

const written = (plan) => plan.ops.map((op) => op.replaceOne.replacement);

test('thêm bản ghi thiếu, ghi đè bản ghi cùng _id', () => {
    const plan = planRestore('customers', [{ _id: 'a', id: 'KH001', name: 'Mới' }, { _id: 'b', id: 'KH002' }], [{ _id: 'a', id: 'KH001', name: 'Cũ' }]);
    assert.deepEqual([plan.added, plan.updated, plan.conflicts.length], [1, 1, 0]);
    assert.equal(written(plan)[0].name, 'Mới');
});

test('trùng mã giao dịch nhưng khác _id là xung đột, khác năm thì không', () => {
    const existing = [{ _id: 'x', id: 'GD0001', working_year: 2026 }];
    assert.deepEqual(planRestore('transactions', [{ _id: 'y', id: 'GD0001', working_year: 2026 }], existing).conflicts, ['2026/GD0001']);
    assert.equal(planRestore('transactions', [{ _id: 'y', id: 'GD0001', working_year: 2025 }], existing).added, 1);
});

test('bộ đếm không lùi và giữ _id đang có', () => {
    const existing = [{ _id: 'now', code: 'transaction_2026', seq: 90 }];
    assert.deepEqual(written(planRestore('counters', [{ _id: 'old', code: 'transaction_2026', seq: 70 }], existing)), [{ _id: 'now', code: 'transaction_2026', seq: 90 }]);
    assert.equal(written(planRestore('counters', [{ _id: 'old', code: 'transaction_2026', seq: 95 }], existing))[0].seq, 95);
});

test('tài khoản đang có được giữ nguyên, tài khoản thiếu được thêm', () => {
    const plan = planRestore('users', [{ _id: 'old', username: 'admin' }, { _id: 'b', username: 'ban' }], [{ _id: 'now', username: 'admin' }]);
    assert.equal(plan.kept, 1);
    assert.deepEqual(written(plan).map((u) => u.username), ['ban']);
});

test('tài khoản ngân hàng luôn chỉ có một', () => {
    assert.equal(written(planRestore('bank_account_config', [{ _id: 'old', bank_code: 'VCB' }], [{ _id: 'now', bank_code: 'ACB' }]))[0]._id, 'now');
});

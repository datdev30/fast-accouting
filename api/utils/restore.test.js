import test from 'node:test';
import assert from 'node:assert/strict';
import { replayPayments } from './payments.js';
import { planRestore, restoreMismatches } from './restore.js';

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

test('bản sao đồng bộ trùng khoản gốc nhưng khác _id là xung đột', () => {
    const copy = (_id, id) => ({ _id, id, working_year: 2026, carried_from: '2025/GD0001' });
    assert.equal(planRestore('transactions', [copy('a', 'GD0001')], [copy('b', 'GD0002')]).conflicts.length, 1);
    assert.equal(planRestore('transactions', [copy('a', 'GD0001')], [copy('a', 'GD0001')]).updated, 1);
});

test('chặn khôi phục khi lần trả ghi sau ngày sao lưu không còn khớp', () => {
    const day = (s) => new Date(`${s}T00:00:00Z`);
    const open = { _id: 't', id: 'GD0001', working_year: 2026, amount: 1_000_000, interest_rate_snapshot: 1, transaction_date: day('2026-01-01'), status: 'OPEN' };
    const pay = (_id, amount, kept = []) => {
        const payment = { _id, customer_id: 'KH001', working_year: 2026, amount, payment_date: day(`2026-05-0${kept.length + 1}`), voided_at: null };
        return { ...payment, ...replayPayments([open], kept, [payment])[0].allocation };
    };
    const check = (now, file) => restoreMismatches(now, file, {
        transactions: planRestore('transactions', file.transactions, now.transactions),
        payments: planRestore('payments', file.payments, now.payments),
    });
    const part = pay('p1', 100_000);
    const before = { transactions: [open], payments: [] };

    // Trả một phần sau ngày sao lưu: khoản nợ không đổi nên vẫn khớp
    assert.deepEqual(check({ transactions: [open], payments: [part] }, before), []);
    // Trả hết sau ngày sao lưu: khôi phục sẽ mở lại khoản đã trả
    const rest = pay('p2', part.total_after, [part]);
    const paid = { ...open, status: 'PAID', closed_at: rest.payment_date, closed_by_payment: 'p2' };
    assert.deepEqual(check({ transactions: [paid], payments: [part, rest] }, before), ['2026/GD0001']);
    // Đã hủy lần trả đó thì khôi phục được
    assert.deepEqual(check({ transactions: [open], payments: [part, { ...rest, voided_at: day('2026-06-01') }] }, before), []);
    // Lần trả trong file đã bị sửa thành lần khác: khôi phục sẽ tính cả hai
    const replaced = pay('p3', 50_000);
    assert.deepEqual(check({ transactions: [open], payments: [{ ...part, voided_at: day('2026-06-01') }, replaced] }, { transactions: [open], payments: [part] }), ['2026/GD0001']);
    // Khôi phục vào hệ thống trống
    assert.deepEqual(check({ transactions: [], payments: [] }, { transactions: [paid], payments: [part, rest] }), []);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { carryTransaction } from './carryOver.js';
import { calculateCustomerDebt } from './customerHelpers.js';
import { linesByTransaction, replayPayments, txBalance, txKey } from './payments.js';

const d = (s) => new Date(`${s}T00:00:00Z`);
const source = { _id: 'x', id: 'GD0001', working_year: 2025, customer_id: 'KH001', type: 'MUA', amount: 10_000_000, content: 'Phân', interest_rate_snapshot: 2, transaction_date: d('2025-03-01'), status: 'OPEN' };
const to = (tx, lines, year, id = 'GD0009') => carryTransaction(tx, lines, { id, year, customerId: 'KH001' });
const pay = (txs, kept, _id, amount, date) => {
    const payment = { _id, customer_id: 'KH001', amount, payment_date: d(date), order_at: d(date) };
    const [{ allocation }] = replayPayments(txs, kept, [payment]);
    return { ...payment, ...allocation };
};
const figures = ({ principal, interest, total, months, since }) => ({ principal, interest, total, months, since });
const dates = ['2026-01-01', '2026-02-17', '2026-07-30', '2027-05-05'].map(d);

test('khoản chưa trả lần nào: bản sao nợ y như khoản gốc ở mọi ngày', () => {
    const copy = to(source, [], 2026);
    assert.equal(copy.carried_from, '2025/GD0001');
    for (const day of dates) assert.deepEqual(figures(txBalance(copy, [], day)), figures(txBalance(source, [], day)));
});

test('khoản đã trả một phần: số nợ không đổi, kể cả khi chuyển tiếp hai năm và trả thêm', () => {
    const first = pay([source], [], 'p1', 3_000_000, '2025-09-10');
    const lines = linesByTransaction([first]).GD0001;
    const copy = to(source, lines, 2026);
    for (const day of dates) assert.deepEqual(figures(txBalance(copy, [], day)), figures(txBalance(source, lines, day)));

    const second = pay([source], [first], 'p2', 1_000_000, '2026-02-10');
    const onCopy = pay([copy], [], 'q1', 1_000_000, '2026-02-10');
    assert.deepEqual([onCopy.interest_paid, onCopy.principal_paid], [second.interest_paid, second.principal_paid]);

    const copyLines = linesByTransaction([onCopy])[txKey(copy)];
    const again = to(copy, copyLines, 2027);
    assert.deepEqual(again.carried_lines.map((l) => l.year), [2025, 2026]);
    const expected = txBalance(source, linesByTransaction([first, second]).GD0001, d('2027-05-05'));
    assert.deepEqual(figures(txBalance(again, [], d('2027-05-05'))), figures(expected));
});

test('tiền thu ở năm cũ không tính vào đã thu của năm mới', () => {
    const copy = to(source, linesByTransaction([pay([source], [], 'p1', 3_000_000, '2025-09-10')]).GD0001, 2026);
    const debt = calculateCustomerDebt([copy], d('2026-02-01'));
    assert.equal(debt.collected, 0);
    assert.equal(debt.totalDebt, txBalance(copy, [], d('2026-02-01')).total);
});

test('không trừ lần trả mới vào trước ngày của lần trả đã mang sang', () => {
    const copy = to(source, linesByTransaction([pay([source], [], 'p1', 3_000_000, '2025-09-10')]).GD0001, 2026);
    assert.equal(replayPayments([copy], [], [{ _id: 'q', amount: 1000, payment_date: d('2025-08-01') }])[0].allocation.lines.length, 0);
});

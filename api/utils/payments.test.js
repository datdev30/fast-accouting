import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculateInterestAmount, vnDay } from './interest.js';
import { allocatePayment, interestToDate, linesByTransaction, replayPayments, txBalance } from './payments.js';

const day = (s) => new Date(`${s}T00:00:00Z`);
const plusDays = (d, n) => new Date(d.getTime() + n * 86400000);
const tx = (id, amount, rate, date) => ({ id, amount, interest_rate_snapshot: rate, transaction_date: day(date), status: 'OPEN' });
const debts = [tx('A', 10e6, 1.5, '2026-03-01'), tx('B', 20e6, 2, '2026-06-01'), tx('C', 5e6, 1, '2026-08-01')];
const asPayment = (date, result) => ({ payment_date: day(date), lines: result.lines });

test('trả 10 triệu: hết lãi mọi khoản rồi mới trừ gốc khoản cũ nhất', () => {
    const r = allocatePayment(debts, {}, 10e6, day('2026-09-01'));
    assert.deepEqual(r.lines.map((l) => [l.transaction_id, l.interest_paid, l.principal_paid]), [['A', 900000, 7850000], ['B', 1200000, 0], ['C', 50000, 0]]);
    assert.deepEqual([r.total_before, r.total_after, r.unallocated], [37150000, 27150000, 0]);

    const map = linesByTransaction([asPayment('2026-09-01', r)]);
    const total = debts.reduce((s, t) => s + txBalance(t, map[t.id], day('2026-12-01')).total, 0);
    assert.equal(total, 28597000);
});

test('trả không đủ lãi thì không đụng tới gốc', () => {
    const r = allocatePayment(debts, {}, 1000000, day('2026-09-01'));
    assert.deepEqual(r.lines.map((l) => [l.interest_paid, l.principal_paid]), [[900000, 0], [100000, 0], [0, 0]]);
});

test('không trả trước thì lãi giống hệt cách tính cũ ở mọi ngày', () => {
    for (let n = 0; n < 400; n++) {
        const end = plusDays(debts[0].transaction_date, n);
        assert.equal(interestToDate(debts[0], [], end).rounded_interest, calculateInterestAmount(10e6, 1.5, debts[0].transaction_date, end).rounded_interest);
    }
});

test('chia nhỏ lần trả không làm mất lãi do làm tròn ngày', () => {
    const t = tx('A', 10e6, 2, '2026-01-01');
    const payments = [];
    for (let n = 9; n < 89; n += 10) {
        const date = plusDays(t.transaction_date, n);
        payments.push({ payment_date: date, lines: allocatePayment([t], linesByTransaction(payments), 1000, date).lines });
    }
    const end = plusDays(t.transaction_date, 89);
    const { months, rounded_interest } = interestToDate(t, linesByTransaction(payments).A, end);
    assert.equal(months, 3);
    assert.ok(Math.abs(rounded_interest - 600000) <= 1000, String(rounded_interest));
});

test('mỗi đồng trả vào đều có chỗ, trả đủ thì đóng hết các khoản', () => {
    const payments = [];
    let received = 0;
    for (const [date, amount] of [['2026-08-10', 3333333], ['2026-09-21', 5000001], ['2026-10-05', 12000000]]) {
        const r = allocatePayment(debts, linesByTransaction(payments), amount, day(date));
        assert.equal(r.interest_paid + r.principal_paid, amount);
        payments.push(asPayment(date, r));
        received += amount;
    }
    const map = linesByTransaction(payments);
    assert.equal(debts.reduce((s, t) => s + txBalance(t, map[t.id], day('2026-10-05')).prepaid.total, 0), received);

    const due = debts.reduce((s, t) => s + txBalance(t, map[t.id], day('2026-12-01')).total, 0);
    const last = allocatePayment(debts, map, due, day('2026-12-01'));
    assert.ok(last.lines.every((l) => l.closed));
    assert.equal(allocatePayment(debts, map, due + 1, day('2026-12-01')).unallocated, 1);
});

test('lãi còn nợ tự kiểm được: gốc còn × lãi suất × số tháng từ lần trả trước + lãi cũ chưa trả', () => {
    const t = tx('A', 10_000_000, 1.5, '2026-03-01');
    const payments = [];
    for (const [amount, date] of [[500_000, '2026-09-01'], [3_000_000, '2026-10-01'], [100_000, '2026-11-15']]) {
        const payment = allocatePayment([t], linesByTransaction(payments), amount, new Date(date));
        payments.push({ ...payment, payment_date: date });
    }
    for (const asOf of ['2026-11-20', '2026-12-15', '2027-03-01']) {
        const b = txBalance(t, linesByTransaction(payments).A, new Date(asOf));
        const byHand = b.principal * 0.015 * b.months_since + b.interest_carried;
        assert.ok(Math.abs(b.interest - byHand) <= 1000, `${asOf}: ${b.interest} so với ${byHand}`);
    }
});

test('tính lại chuỗi lần trả cho kết quả như nhập đúng ngay từ đầu', () => {
    const pay = (amount, date) => ({ amount, payment_date: day(date) });
    const [first, second, third] = [pay(5e6, '2026-09-01'), pay(8e6, '2026-10-01'), pay(6e6, '2026-11-01')];
    const all = replayPayments(debts, [], [first, second, third]);
    const kept = [{ ...first, lines: all[0].allocation.lines }];
    const tail = replayPayments(debts, kept, [second, third]);
    assert.deepEqual(tail.map((r) => r.allocation), all.slice(1).map((r) => r.allocation));

    const closing = replayPayments(debts, [], [pay(37150000, '2026-09-01'), second]);
    assert.ok(closing[0].allocation.lines.every((l) => l.closed));
    assert.deepEqual([closing[1].allocation.lines.length, closing[1].allocation.unallocated], [0, 8e6]);
});

test('dòng diễn giải trên phiếu cộng trừ khớp từng bước và dừng ở số dư hiện tại', () => {
    const replayed = replayPayments(debts, [], [{ amount: 1e6, payment_date: day('2026-09-01') }, { amount: 12e6, payment_date: day('2026-10-05') }]);
    const map = linesByTransaction(replayed.map((r) => ({ ...r.payment, lines: r.allocation.lines })));
    for (const t of debts) {
        const b = txBalance(t, map[t.id], day('2026-12-01'));
        const [due, paid] = [b.steps.filter((s) => s.kind === 'due'), b.steps.filter((s) => s.kind === 'paid')];
        assert.equal(due[0].principal, t.amount);
        paid.forEach((p) => assert.ok(p.label.startsWith(p.date === '01/09/2026' ? 'Khách trả lần 1' : 'Khách trả lần 2'), p.label));
        assert.equal(-paid.reduce((s, x) => s + x.total, 0), b.prepaid.total);
        paid.forEach((p, i) => {
            const next = b.steps[b.steps.indexOf(p) + 1];
            if (next) assert.equal(next.principal, due[i].principal + p.principal);
        });
        const end = b.steps.at(-1);
        if (end.kind === 'left') assert.deepEqual([end.principal, end.interest, end.months], [b.principal, b.interest, b.months_since]);
        else assert.equal(b.total, 0);
    }
    assert.deepEqual(txBalance(debts[0], [], day('2026-12-01')).steps, []);

    const settled = { ...debts[1], status: 'PAID', closed_at: day('2026-12-01'), ...(() => { const x = interestToDate(debts[1], map.B, day('2026-12-01')); return { final_interest: x.rounded_interest, final_months: x.months }; })() };
    const open = txBalance(debts[1], map.B, day('2026-12-01'));
    const last = txBalance(settled, map.B).steps.at(-1);
    assert.deepEqual([last.principal, last.interest, last.months], [open.principal, open.interest, open.months_since]);
});

test('hôm nay tính theo giờ Việt Nam', () => {
    assert.equal(vnDay(new Date('2026-12-14T16:59:00Z')).toISOString(), '2026-12-14T00:00:00.000Z');
    assert.equal(vnDay(new Date('2026-12-14T17:30:00Z')).toISOString(), '2026-12-15T00:00:00.000Z');
});

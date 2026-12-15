import { calculateTimeUnits, vnDay } from './interest.js';

const roundThousand = (n) => Math.round(n / 1000) * 1000;

/** Mã giao dịch dùng để nối với dòng phân bổ; chỉ duy nhất trong một năm làm việc. */
export const txKey = (tx) => String(tx.id ?? tx._id);

/** Các lần trả của một khoản, gồm cả lần đã trả ở năm cũ nếu khoản được đồng bộ sang. */
export const withCarried = (tx, lines = []) => [...(tx.carried_lines ?? []), ...lines];

/** Tiền đã thu của khoản này ở các năm trước khi đồng bộ sang. */
export function carriedTotals(tx) {
    const totals = { principal: 0, interest: 0, total: 0 };
    for (const line of tx.carried_lines ?? []) {
        totals.principal += line.principal_paid;
        totals.interest += line.interest_paid;
    }
    totals.total = totals.principal + totals.interest;
    return totals;
}

/** Ngày sớm nhất được trả tiếp: ngày vay, hoặc ngày của lần trả cuối ở năm cũ. */
export const payableFrom = (tx) => tx.carried_lines?.at(-1)?.payment_date ?? tx.transaction_date;

/** Thứ tự các lần trả: theo ngày trả, cùng ngày thì theo order_at. */
export const comparePayments = (a, b) => new Date(a.payment_date) - new Date(b.payment_date) || new Date(a.order_at ?? 0) - new Date(b.order_at ?? 0);

/** Gom các dòng phân bổ có trừ tiền theo mã giao dịch, xếp theo ngày trả; no là lần trả thứ mấy của khách. */
export function linesByTransaction(payments) {
    const map = {};
    const sorted = [...payments].sort(comparePayments);
    const counts = {};
    for (const payment of sorted) {
        const no = counts[payment.customer_id] = (counts[payment.customer_id] ?? 0) + 1;
        for (const line of payment.lines ?? []) {
            if (!line.interest_paid && !line.principal_paid) continue;
            (map[line.transaction_id] ??= []).push({ ...line, no, payment_date: new Date(payment.payment_date) });
        }
    }
    return map;
}

/**
 * Tổng lãi phát sinh từ ngày vay đến asOf, có tính việc gốc giảm sau mỗi lần trả.
 * Số tháng luôn đếm từ ngày vay để quy tắc làm tròn ngày lẻ không bị đếm lại từ đầu.
 */
export function interestToDate(tx, lines = [], asOf = vnDay(), start = tx.transaction_date) {
    const from = new Date(start);
    const rate = Number(tx.interest_rate_snapshot || 0);
    let principal = Number(tx.amount || 0);
    let countedMonths = 0;
    let raw = 0;

    for (const line of withCarried(tx, lines)) {
        const months = Math.max(countedMonths, calculateTimeUnits(from, new Date(line.payment_date)));
        raw += principal * (rate / 100) * (months - countedMonths);
        principal -= line.principal_paid;
        countedMonths = months;
    }

    const months = Math.max(countedMonths, calculateTimeUnits(from, asOf));
    raw += principal * (rate / 100) * (months - countedMonths);
    return { months, months_since: months - countedMonths, raw_interest: raw, rounded_interest: roundThousand(raw) };
}

const viDate = (value) => {
    const d = new Date(value);
    return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
};

/**
 * Các dòng diễn giải trên phiếu in của một khoản đã có lần trả: nợ đến ngày trả, khách trả, còn lại.
 * Dòng cuối luôn bằng số dư hiện tại. Khoản chưa có lần trả nào thì trả về mảng rỗng.
 */
export function statementSteps(tx, lines, balance) {
    const row = (kind, date, label, principal, interest, months = null) => ({ kind, date, label, principal, interest, total: principal + interest, months });
    const period = (prev) => `lãi tính từ ${viDate(prev.payment_date)}${prev.interest_after ? `, gồm lãi cũ ${prev.interest_after.toLocaleString('vi-VN')}` : ''}`;
    const steps = [];

    lines.forEach((line, i) => {
        const prev = lines[i - 1];
        const day = viDate(line.payment_date);
        steps.push(prev
            ? row('due', '', `Nợ đến ${day}, ${period(prev)}`, line.principal_before, line.interest_before, line.months - prev.months)
            : row('due', viDate(tx.transaction_date), `Nợ đến ${day}`, line.principal_before, line.interest_before, line.months));
        steps.push(row('paid', day, `Khách trả lần ${line.no}${line.year ? ` năm ${line.year}` : ''}${line.closed ? ', hết nợ khoản này' : ''}`, -line.principal_paid, -line.interest_paid));
    });

    const last = lines.at(-1);
    if (!last || last.closed) return steps;
    if (tx.status === 'PAID') {
        const interest = balance.interest - balance.prepaid.interest;
        steps.push(row('left', tx.closed_at ? viDate(tx.closed_at) : '', `Tất toán phần còn lại, ${period(last)}`, last.principal_after, interest, balance.months - last.months));
    } else {
        steps.push(row('left', '', `Còn lại đến nay, ${period(last)}`, balance.principal, balance.interest, balance.months_since));
    }
    return steps;
}

/**
 * Số dư của một giao dịch. Khoản OPEN trả về phần còn nợ; khoản PAID trả về số đã tất toán.
 * prepaid là phần đã trả trước qua các lần trả một phần. Lãi còn nợ tự kiểm được bằng
 * principal × lãi suất × months_since + interest_carried (lãi cũ chưa trả hết), tính từ ngày since.
 */
export function txBalance(tx, yearLines = [], asOf = vnDay()) {
    const lines = withCarried(tx, yearLines);
    const prepaid = { principal: 0, interest: 0, total: 0 };
    for (const line of lines) {
        prepaid.principal += line.principal_paid;
        prepaid.interest += line.interest_paid;
    }
    prepaid.total = prepaid.principal + prepaid.interest;

    const amount = Number(tx.amount || 0);
    if (tx.status === 'PAID') {
        const interest = Number(tx.final_interest || 0);
        const settled = { principal: amount, interest, total: Number(tx.final_total ?? amount + interest), months: tx.final_months || 0, prepaid };
        return { ...settled, steps: statementSteps(tx, lines, settled) };
    }

    const calc = interestToDate(tx, yearLines, asOf);
    const principal = amount - prepaid.principal;
    const interest = Math.max(0, calc.rounded_interest - prepaid.interest);
    const last = lines.at(-1);
    const open = {
        principal,
        interest,
        total: principal + interest,
        months: calc.months,
        months_since: calc.months_since,
        since: last?.payment_date ?? null,
        interest_carried: last?.interest_after ?? 0,
        prepaid,
    };
    return { ...open, steps: statementSteps(tx, lines, open) };
}

/**
 * Phân bổ một khoản trả: trừ hết lãi của mọi khoản trước, còn dư mới trừ gốc, khoản cũ trước.
 * @param {object[]} transactions  các khoản OPEN có từ trước hoặc đúng ngày trả
 */
export function allocatePayment(transactions, lineMap, amount, paymentDate) {
    const rows = [...transactions]
        .sort((a, b) => new Date(a.transaction_date) - new Date(b.transaction_date) || txKey(a).localeCompare(txKey(b)))
        .map((tx) => {
            const balance = txBalance(tx, lineMap[txKey(tx)], paymentDate);
            return {
                transaction_id: txKey(tx),
                content: tx.content ?? '',
                transaction_date: new Date(tx.transaction_date),
                rate: Number(tx.interest_rate_snapshot || 0),
                months: balance.months,
                months_since: balance.months_since,
                since: balance.since,
                interest_carried: balance.interest_carried,
                principal_before: balance.principal,
                interest_before: balance.interest,
                interest_paid: 0,
                principal_paid: 0,
            };
        });

    let left = amount;
    for (const kind of ['interest', 'principal']) {
        for (const row of rows) {
            const paid = Math.min(left, row[`${kind}_before`]);
            row[`${kind}_paid`] = paid;
            left -= paid;
        }
    }

    const sum = (key) => rows.reduce((total, row) => total + row[key], 0);
    const totalBefore = sum('principal_before') + sum('interest_before');
    for (const row of rows) {
        row.principal_after = row.principal_before - row.principal_paid;
        row.interest_after = row.interest_before - row.interest_paid;
        row.closed = row.principal_after + row.interest_after === 0;
    }

    return {
        amount,
        unallocated: left,
        interest_paid: sum('interest_paid'),
        principal_paid: sum('principal_paid'),
        total_before: totalBefore,
        total_after: totalBefore - amount + left,
        lines: rows,
    };
}

/**
 * Tính lại lần lượt một chuỗi lần trả, nối tiếp sau các lần đã giữ nguyên.
 * @param {object[]} transactions  các khoản ở trạng thái OPEN trước khi chuỗi bắt đầu
 * @param {object[]} kept  các lần trả trước đó, không đổi
 * @param {object[]} queue  các lần trả cần tính, đã xếp theo comparePayments
 */
export function replayPayments(transactions, kept, queue) {
    const isoDay = (date) => new Date(date).toISOString().slice(0, 10);
    const done = [...kept];
    const closed = new Set();
    return queue.map((payment) => {
        const eligible = transactions.filter((tx) => !closed.has(txKey(tx)) && isoDay(payableFrom(tx)) <= isoDay(payment.payment_date));
        const allocation = allocatePayment(eligible, linesByTransaction(done), payment.amount, new Date(payment.payment_date));
        done.push({ ...payment, lines: allocation.lines });
        for (const line of allocation.lines) if (line.closed) closed.add(line.transaction_id);
        return { payment, allocation };
    });
}

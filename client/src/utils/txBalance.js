import { toDisplayDate } from './dateUtils';

/**
 * Số dư một giao dịch do API tính sẵn: khoản chưa trả là phần còn nợ sau các lần trả trước,
 * khoản đã trả là số đã tất toán. Tự cộng gốc + lãi nếu API chưa gửi kèm số dư.
 */
export function txBalance(tx) {
    if (tx?.balance) return tx.balance;
    const principal = Number(tx?.amount) || 0;
    const interest = Math.max(0, Number(tx?.interest_calculation?.rounded_interest) || 0);
    return { principal, interest, total: principal + interest, prepaid: { principal: 0, interest: 0, total: 0 } };
}

/** Số tháng dùng để tính tiền lãi đang hiện; khoản đã trả trước thì tính từ lần trả gần nhất. */
export const interestMonths = (tx) => Number(tx.balance?.months_since ?? tx.balance?.months ?? tx.interest_calculation?.months ?? 0);

/** Nêu kỳ tính lãi sau lần trả trước, vd "lãi tính từ 01/09/2026, cộng lãi cũ 50.000". */
export function interestPeriod({ since, interest_carried: carried }) {
    if (!since) return '';
    return `lãi tính từ ${toDisplayDate(String(since).slice(0, 10))}${carried ? `, cộng lãi cũ ${carried.toLocaleString('vi-VN')}` : ''}`;
}

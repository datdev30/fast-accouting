import { txKey, withCarried } from './payments.js';

/** Dấu nối bản sao với khoản gốc, vd "2025/GD0001"; mỗi khoản gốc chỉ có một bản sao trong một năm. */
export const carriedKey = (tx) => `${tx.working_year}/${txKey(tx)}`;

/**
 * Bản sao một khoản chưa trả sang năm làm việc khác.
 * Giữ ngày vay, số tiền, lãi suất và mang theo các lần đã trả một phần, nên số nợ không đổi.
 */
export function carryTransaction(tx, lines, { id, year, customerId }) {
    const carried = withCarried(tx, lines).map((line) => ({ year: tx.working_year, ...line }));
    return {
        id,
        working_year: year,
        customer_id: customerId,
        type: tx.type,
        amount: tx.amount,
        content: tx.content,
        transaction_date: tx.transaction_date,
        interest_rate_snapshot: tx.interest_rate_snapshot,
        status: 'OPEN',
        carried_from: carriedKey(tx),
        ...(carried.length && { carried_lines: carried }),
        image_drive_file_id: tx.image_drive_file_id ?? null,
        image_mime_type: tx.image_mime_type ?? null,
        image_original_name: tx.image_original_name ?? null,
        image_uploaded_at: tx.image_uploaded_at ?? null,
    };
}

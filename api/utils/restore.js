import { carriedTotals, linesByTransaction, txKey } from './payments.js';

const codeOf = (doc) => String(doc.code);

/** Mã nghiệp vụ không được trùng trong từng bảng. */
const KEY_OF = {
    customers: (doc) => String(doc.id ?? doc._id).trim(),
    transactions: (doc) => `${doc.working_year ?? 2025}/${String(doc.id ?? doc._id).trim()}`,
    users: (doc) => String(doc.username),
    interest_configs: codeOf,
    counters: codeOf,
    bank_account_config: () => 'default'
};

/** Các bảng mà bản ghi trùng mã nhưng khác _id vẫn là một, nên ghi vào bản ghi đang có. */
const MERGE_BY_KEY = new Set(['interest_configs', 'counters', 'bank_account_config']);

/**
 * Lập danh sách lệnh ghi để khôi phục một bảng, chưa ghi gì.
 * Không xóa bản ghi nào; tài khoản đang có được giữ nguyên để không ai mất mật khẩu hiện tại.
 */
export function planRestore(name, docs, existing) {
    const keyOf = KEY_OF[name] ?? ((doc) => String(doc._id));
    const byId = new Map(existing.map((doc) => [String(doc._id), doc]));
    const byKey = new Map(existing.map((doc) => [keyOf(doc), doc]));
    // Mỗi khoản gốc chỉ được có một bản sao trong một năm, giống ràng buộc của bảng giao dịch
    const carriedKeyOf = (doc) => doc.carried_from && `${doc.working_year}|${doc.carried_from}`;
    const byCarried = new Map(existing.filter(carriedKeyOf).map((doc) => [carriedKeyOf(doc), doc]));
    const plan = { ops: [], added: 0, updated: 0, kept: 0, conflicts: [] };

    for (const doc of docs) {
        const sameId = byId.get(String(doc._id));
        const sameKey = byKey.get(keyOf(doc));
        const sameCarried = byCarried.get(carriedKeyOf(doc));

        if (name === 'users' && (sameId || sameKey)) {
            plan.kept += 1;
            continue;
        }
        if ((sameKey && sameKey !== sameId && (sameId || !MERGE_BY_KEY.has(name))) || (sameCarried && sameCarried !== sameId)) {
            plan.conflicts.push(keyOf(doc));
            continue;
        }

        const target = sameId ?? sameKey;
        const replacement = { ...doc, _id: target?._id ?? doc._id };
        // Bộ đếm chỉ được tiến, nếu lùi thì mã mới sẽ trùng mã đã cấp
        if (name === 'counters') replacement.seq = Math.max(Number(doc.seq) || 0, Number(target?.seq) || 0);

        plan.ops.push({ replaceOne: { filter: { _id: replacement._id }, replacement, upsert: true } });
        plan[target ? 'updated' : 'added'] += 1;
    }
    return plan;
}

const isoDay = (date) => (date ? new Date(date).toISOString().slice(0, 10) : null);

/** Mã các khoản có số liệu không nối khớp với những lần trả đã ghi. */
function paymentMismatches(transactions, payments) {
    const bad = new Set();
    const closed = new Set();
    const txByKey = new Map(transactions.map((tx) => [`${tx.working_year ?? 2025}/${txKey(tx)}`, tx]));
    const years = Map.groupBy(payments.filter((p) => !p.voided_at), (p) => p.working_year);

    for (const [year, rows] of years) {
        for (const [id, lines] of Object.entries(linesByTransaction(rows))) {
            const key = `${year}/${id}`;
            const tx = txByKey.get(key);
            let prev = tx?.carried_lines?.at(-1);
            let principal = tx ? Number(tx.amount) - carriedTotals(tx).principal : null;
            const matches = tx && lines.every((line) => {
                const ok = line.principal_before === principal
                    && (line.interest_carried ?? 0) === (prev?.interest_after ?? 0)
                    && isoDay(line.since) === isoDay(prev?.payment_date)
                    && Number(line.rate || 0) === Number(tx.interest_rate_snapshot || 0)
                    && isoDay(line.transaction_date) === isoDay(tx.transaction_date);
                principal -= line.principal_paid;
                prev = line;
                return ok;
            });
            if (prev?.closed) closed.add(key);
            const paid = tx?.status === 'PAID';
            const statusOk = prev?.closed ? paid : !paid || isoDay(tx.closed_at) >= isoDay(prev?.payment_date);
            if (!matches || !statusOk) bad.add(key);
        }
    }
    for (const [key, tx] of txByKey) if (tx.closed_by_payment && !closed.has(key)) bad.add(key);
    return bad;
}

/**
 * Mã các khoản sẽ lệch với nhật ký trả tiền nếu khôi phục, vd có lần trả ghi sau ngày sao lưu.
 * Chỗ đã lệch sẵn trong hệ thống hoặc trong file thì không tính.
 */
export function restoreMismatches(existing, docs, plans) {
    const after = (name) => {
        const byId = new Map((existing[name] ?? []).map((doc) => [String(doc._id), doc]));
        for (const { replaceOne: { replacement } } of plans[name]?.ops ?? []) byId.set(String(replacement._id), replacement);
        return [...byId.values()];
    };
    const known = new Set([
        ...paymentMismatches(existing.transactions ?? [], existing.payments ?? []),
        ...paymentMismatches(docs.transactions ?? [], docs.payments ?? []),
    ]);
    return [...paymentMismatches(after('transactions'), after('payments'))].filter((key) => !known.has(key));
}

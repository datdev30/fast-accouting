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
    const plan = { ops: [], added: 0, updated: 0, kept: 0, conflicts: [] };

    for (const doc of docs) {
        const sameId = byId.get(String(doc._id));
        const sameKey = byKey.get(keyOf(doc));

        if (name === 'users' && (sameId || sameKey)) {
            plan.kept += 1;
            continue;
        }
        if (sameKey && sameKey !== sameId && (sameId || !MERGE_BY_KEY.has(name))) {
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

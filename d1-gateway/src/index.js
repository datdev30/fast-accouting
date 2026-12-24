import { createHash, timingSafeEqual } from 'node:crypto';

const MIN_SECRET_LENGTH = 32;
const sha256 = (text) => createHash('sha256').update(text).digest();

/** Kiểm tra khóa bí mật trong header Authorization; chưa đặt khóa thì từ chối mọi yêu cầu. */
function isAuthorized(request, secret) {
    if (!secret || secret.length < MIN_SECRET_LENGTH) return false;
    return timingSafeEqual(sha256(request.headers.get('Authorization') ?? ''), sha256(`Bearer ${secret}`));
}

const isStatement = (s) => typeof s?.sql === 'string' && s.sql.trim() !== '' && (s.params === undefined || Array.isArray(s.params));

/**
 * Cổng vào D1 cho API: POST /batch nhận [{ sql, params }] và chạy trong một transaction.
 * Một câu lỗi thì không câu nào được ghi.
 */
export default {
    async fetch(request, env) {
        if (!isAuthorized(request, env.GATEWAY_SECRET)) return Response.json({ error: 'Unauthorized' }, { status: 401 });
        if (request.method !== 'POST' || new URL(request.url).pathname !== '/batch') {
            return Response.json({ error: 'Not found' }, { status: 404 });
        }

        const statements = await request.json().catch(() => null);
        if (!Array.isArray(statements) || statements.length === 0 || !statements.every(isStatement)) {
            return Response.json({ error: 'Body must be a non-empty array of { sql, params }' }, { status: 400 });
        }

        try {
            const results = await env.DB.batch(statements.map(({ sql, params = [] }) => env.DB.prepare(sql).bind(...params)));
            return Response.json(results.map(({ results: rows, meta }) => ({ rows, changes: meta.changes })));
        } catch (error) {
            // API dựa vào nội dung lỗi để nhận ra trùng mã hoặc mất khóa ghi tiền
            return Response.json({ error: error.message }, { status: 422 });
        }
    },
};

import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import logger from '../utils/logger.js';

const MAX_BYTES = 50_000;
const MAX_BEFORE_BYTES = 4_000_000;
const TIMEOUT_MS = 3000;
const SECRET_KEYS = /pass|^pin$|pin_hash|token|secret/i;

/** Tên thao tác hiện trong log; dòng khớp đầu tiên được dùng. Không ghi các lệnh xem trước vì chúng không đổi gì. */
const ACTIONS = [
    ['POST /auth/login', 'Đăng nhập'],
    ['POST /auth/logout', 'Đăng xuất'],
    ['POST /auth/register', 'Tạo tài khoản'],
    ['POST /customers/delete-secure', 'Xóa khách hàng'],
    ['POST /customers', 'Thêm khách hàng'],
    ['PATCH /customers/', 'Sửa khách hàng'],
    ['POST /transactions/carry-over', 'Chuyển nợ sang năm mới'],
    ['POST /transactions/bulk-pay', 'Tất toán nhiều khoản'],
    ['POST /transactions/delete-secure', 'Xóa giao dịch'],
    ['POST /transactions/', 'Tải ảnh chứng từ'],
    ['DELETE /transactions/', 'Xóa ảnh chứng từ'],
    ['POST /transactions', 'Thêm giao dịch'],
    ['PATCH /transactions/', 'Sửa giao dịch'],
    ['POST /payments/void', 'Hủy lần trả tiền'],
    ['POST /payments/delete', 'Xóa lần trả đã hủy'],
    ['POST /payments/recalc', 'Tính lại lần trả tiền'],
    ['POST /payments', 'Ghi lần trả tiền'],
    ['POST /interest-configs/delete-secure', 'Xóa loại lãi'],
    ['POST /interest-configs', 'Thêm loại lãi'],
    ['PATCH /interest-configs/', 'Sửa loại lãi'],
    ['POST /users/delete-secure', 'Xóa người dùng'],
    ['POST /users', 'Thêm người dùng'],
    ['PATCH /users/', 'Sửa người dùng'],
    ['PUT /info', 'Sửa thông tin phần mềm'],
    ['POST /backup/import', 'Khôi phục dữ liệu'],
    ['GET /backup/export', 'Tải file sao lưu'],
    ['PUT /bank-account-config', 'Lưu tài khoản ngân hàng'],
    ['PATCH /bank-account-config', 'Sửa tài khoản ngân hàng'],
    ['POST /system-notifications/delete-secure', 'Xóa thông báo'],
    ['POST /system-notifications', 'Thêm thông báo'],
    ['PATCH /system-notifications/', 'Sửa thông báo'],
    ['PUT /working-year', 'Đổi năm làm việc'],
    ['POST /audit-logs/delete-secure', 'Xóa nhật ký thao tác'],
    ['PUT /drive-oauth', 'Sửa kết nối Google Drive'],
    ['POST /drive-oauth', 'Kết nối Google Drive'],
    ['POST /reports', 'Xuất PDF nhiều khách'],
    ['GET /reports/', 'Xuất PDF công nợ'],
];

/** Tên thao tác của một yêu cầu, null nếu không cần ghi log. */
export function actionOf(method, path) {
    const route = `${method} ${path.replace(/^\/api/, '').replace(/\/+$/, '')}`;
    if (route.endsWith('/preview')) return null;
    const known = ACTIONS.find(([prefix]) => route.startsWith(prefix));
    if (known) return known[1];
    return ['GET', 'HEAD', 'OPTIONS'].includes(method) ? null : route;
}

/** Bản sao để lưu log: che mật khẩu, PIN, token; nội dung quá lớn thì chỉ ghi kích thước. */
export function redact(value, maxBytes = MAX_BYTES) {
    if (value === undefined || value === null) return null;
    if (typeof value === 'string' || Buffer.isBuffer(value)) return { bytes: Buffer.byteLength(value) };
    const text = JSON.stringify(value, (key, item) => (SECRET_KEYS.test(key) && item !== null ? '***' : item));
    return Buffer.byteLength(text) > maxBytes ? { bytes: Buffer.byteLength(text) } : JSON.parse(text);
}

/** Giữ lại dữ liệu trước khi sửa hoặc xóa để ghi vào log của yêu cầu này. */
export function auditBefore(req, before) {
    req.auditBefore = JSON.parse(JSON.stringify(before ?? null));
}

let connection = null;

/** Đối tượng của thao tác để đọc nhanh trong danh sách: mã, tên và số tiền. */
export function subjectOf(request, before, result) {
    // Phản hồi lỗi có trường code là mã lỗi, không phải mã đối tượng
    const sources = [result?.error ? null : result, before?.customer, before, request].filter((item) => item && !Array.isArray(item));
    const first = (keys) => sources.flatMap((item) => keys.map((key) => item[key])).find((value) => ['string', 'number'].includes(typeof value) && value !== '');
    const amount = first(['amount']);
    const ids = Array.isArray(request?.ids) ? request.ids.filter(Boolean).slice(0, 5).join(', ') : undefined;
    return [
        ids || first(['id', 'code', 'customer_id']),
        first(['content', 'name', 'title', 'display_name', 'username', 'bank_name', 'current_working_year']),
        amount === undefined ? undefined : `${Number(amount).toLocaleString('vi-VN')}\u00a0đ`,
    ].filter((part, i, parts) => part !== undefined && parts.indexOf(part) === i).join(' · ') || null;
}

/** Bảng audit_logs trong MongoDB, dùng kết nối riêng để không phụ thuộc nơi lưu dữ liệu chính. */
export async function auditCollection() {
    connection ??= mongoose.createConnection(process.env.MONGODB_URI, {
        serverSelectionTimeoutMS: TIMEOUT_MS, socketTimeoutMS: TIMEOUT_MS, maxPoolSize: 3, autoIndex: false, autoCreate: false,
    }).asPromise().then(async (opened) => {
        await opened.db.collection('audit_logs').createIndex({ at: -1 });
        return opened;
    }).catch((error) => {
        connection = null;
        throw error;
    });
    return (await connection).db.collection('audit_logs');
}

/** Người thực hiện, lấy từ token; lúc đăng nhập thì lấy tên đã nhập. */
function userOf(req) {
    if (/\/auth\/login\/?$/.test(req.originalUrl)) return { id: null, username: String(req.body?.username ?? '').trim().toLowerCase() || null };
    try {
        const { id, username } = jwt.verify(String(req.headers.authorization ?? '').replace('Bearer ', ''), process.env.JWT_SECRET);
        return { id, username };
    } catch {
        return { id: null, username: null };
    }
}

/**
 * Ghi mọi thao tác của người dùng vào MongoDB, kể cả thao tác bị từ chối.
 * Ghi xong mới gửi phản hồi vì Vercel có thể dừng tiến trình ngay sau đó; ghi log lỗi thì thao tác vẫn hoàn tất.
 */
export function auditLog(req, res, next) {
    const path = req.path;
    const action = actionOf(req.method, path);
    if (!action) return next();

    const startedAt = new Date();
    // Mở kết nối song song với thao tác để không cộng thêm thời gian chờ
    auditCollection().catch(() => {});

    let result = null;
    const sendJson = res.json.bind(res);
    res.json = (body) => {
        result = body;
        return sendJson(body);
    };

    const end = res.end.bind(res);
    res.end = (...args) => {
        res.end = end;
        const [request, before, response] = [redact(req.body), redact(req.auditBefore, MAX_BEFORE_BYTES), redact(result)];
        const entry = {
            at: startedAt,
            ...userOf(req),
            action,
            method: req.method,
            path,
            ok: res.statusCode < 400,
            status: res.statusCode,
            subject: subjectOf(request, before, response) ?? path.match(/\/([A-Z]{2}\d+)/)?.[1] ?? null,
            error: res.statusCode < 400 ? null : response?.error ?? null,
            request,
            before,
            result: response,
            ip: String(req.headers['x-forwarded-for'] ?? req.ip ?? '').split(',')[0].trim().replace('::ffff:', '') || null,
            user_agent: req.headers['user-agent'] ?? null,
            ms: Date.now() - startedAt.getTime(),
        };
        auditCollection()
            .then((collection) => collection.insertOne(entry, { maxTimeMS: TIMEOUT_MS }))
            .catch((error) => logger.error('Audit log failed', { action, path, username: entry.username, error: error.message }))
            .finally(() => end(...args));
        return res;
    };
    next();
}

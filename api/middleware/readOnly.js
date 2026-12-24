import { APIError, ErrorCodes } from '../utils/errors.js';

const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Bật khi READ_ONLY có giá trị khác 0 và false. */
export const isReadOnly = () => !['', '0', 'false'].includes(String(process.env.READ_ONLY ?? '').trim().toLowerCase());

/** Chặn mọi lệnh ghi khi đang chuyển dữ liệu, chỉ còn xem và đăng nhập. */
export function blockWrites(req, res, next) {
    const isLogin = req.method === 'POST' && /^\/api\/auth\/login\/?$/i.test(req.path);
    if (!isReadOnly() || READ_METHODS.has(req.method) || isLogin) return next();
    return next(new APIError('Hệ thống đang bảo trì nên chỉ xem được, chưa lưu được thay đổi. Vui lòng thử lại sau.', 403, ErrorCodes.READ_ONLY_MODE));
}

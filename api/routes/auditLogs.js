import express from 'express';
import mongoose from 'mongoose';
import { auditCollection } from '../middleware/auditLog.js';
import { authMiddleware, requireAdmin } from '../middleware/auth.js';
import { APIError, ErrorCodes } from '../utils/errors.js';
import { verifyAdminPin } from '../utils/helpers.js';

const router = express.Router();
const PAGE_SIZE = 50;
const MAX_DELETE_IDS = 500;
const HOUR = 3_600_000;
/** Các khoảng gần đây có thể xóa; all là toàn bộ nhật ký. */
const RANGES = {
    hour: { label: '1 giờ qua', ms: HOUR },
    day: { label: '1 ngày qua', ms: 24 * HOUR },
    week: { label: '1 tuần qua', ms: 7 * 24 * HOUR },
    month: { label: '30 ngày qua', ms: 30 * 24 * HOUR },
    all: { label: 'toàn thời gian' },
};

/** Điều kiện lọc các dòng nằm trong một khoảng gần đây. */
export function rangeFilter(range) {
    if (!Object.hasOwn(RANGES, range)) throw new APIError('Khoảng thời gian không hợp lệ', 400, ErrorCodes.VALIDATION_ERROR);
    return RANGES[range].ms ? { at: { $gte: new Date(Date.now() - RANGES[range].ms) } } : {};
}

/** Mốc đầu ngày theo giờ Việt Nam, cộng thêm số ngày nếu cần; null nếu không phải ngày hợp lệ. */
function dayStart(ymd, addDays = 0) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(ymd ?? ''))) return null;
    const date = new Date(`${ymd}T00:00:00+07:00`);
    if (Number.isNaN(date.getTime())) return null;
    date.setUTCDate(date.getUTCDate() + addDays);
    return date;
}

/** GET /api/audit-logs?page=&username=&action=&from=&to=&failed=1 — nhật ký thao tác, mới nhất trước. */
router.get('/', authMiddleware, requireAdmin, async (req, res, next) => {
    try {
        const { username, action, from, to, failed } = req.query;
        const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
        const [start, end] = [dayStart(from), dayStart(to, 1)];
        const filter = {
            ...(username && { username: String(username) }),
            ...(action && { action: String(action) }),
            ...(failed === '1' && { ok: false }),
            ...((start || end) && { at: { ...(start && { $gte: start }), ...(end && { $lt: end }) } }),
        };
        const logs = await auditCollection();
        const [items, total, usernames, actions] = await Promise.all([
            logs.find(filter, { projection: { request: 0, before: 0, result: 0 } }).sort({ at: -1, _id: -1 }).skip((page - 1) * PAGE_SIZE).limit(PAGE_SIZE).toArray(),
            logs.countDocuments(filter),
            logs.distinct('username'),
            logs.distinct('action'),
        ]);
        res.json({ items, total, page, pages: Math.max(1, Math.ceil(total / PAGE_SIZE)), usernames: usernames.filter(Boolean), actions });
    } catch (error) {
        next(error);
    }
});

/** GET /api/audit-logs/count?range= — số dòng sẽ bị xóa trong một khoảng, để hiện trước khi xác nhận. */
router.get('/count', authMiddleware, requireAdmin, async (req, res, next) => {
    try {
        const filter = rangeFilter(String(req.query.range));
        res.json({ count: await (await auditCollection()).countDocuments(filter) });
    } catch (error) {
        next(error);
    }
});

/**
 * POST /api/audit-logs/delete-secure { log_ids | range, pin } — xóa các dòng đã chọn hoặc cả một khoảng gần đây.
 * Lần xóa này được ghi thành một dòng nhật ký mới, sau khi đã xóa xong.
 */
router.post('/delete-secure', authMiddleware, requireAdmin, async (req, res, next) => {
    try {
        const { log_ids: ids, range, pin } = req.body;
        if ((ids === undefined) === (range === undefined)) throw new APIError('Chọn các dòng hoặc một khoảng thời gian để xóa', 400, ErrorCodes.VALIDATION_ERROR);
        if (ids !== undefined && !(Array.isArray(ids) && ids.length > 0 && ids.length <= MAX_DELETE_IDS && ids.every((id) => typeof id === 'string' && mongoose.isObjectIdOrHexString(id)))) {
            throw new APIError('Danh sách dòng cần xóa không hợp lệ', 400, ErrorCodes.VALIDATION_ERROR);
        }
        const filter = ids ? { _id: { $in: ids.map((id) => new mongoose.Types.ObjectId(id)) } } : rangeFilter(range);
        await verifyAdminPin(pin, req.currentUser);

        const { deletedCount } = await (await auditCollection()).deleteMany(filter);
        res.json({ message: 'Đã xóa nhật ký', deleted: deletedCount, title: `${deletedCount} dòng · ${ids ? 'chọn từng dòng' : RANGES[range].label}` });
    } catch (error) {
        next(error);
    }
});

/** GET /api/audit-logs/:id — một dòng nhật ký kèm dữ liệu gửi lên, dữ liệu trước đó và kết quả. */
router.get('/:id', authMiddleware, requireAdmin, async (req, res, next) => {
    try {
        const log = mongoose.isObjectIdOrHexString(req.params.id)
            && await (await auditCollection()).findOne({ _id: new mongoose.Types.ObjectId(req.params.id) });
        if (!log) throw new APIError('Không tìm thấy dòng nhật ký này', 404, ErrorCodes.NOT_FOUND);
        res.json(log);
    } catch (error) {
        next(error);
    }
});

export default router;

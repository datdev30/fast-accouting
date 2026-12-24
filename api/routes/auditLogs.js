import express from 'express';
import mongoose from 'mongoose';
import { auditCollection } from '../middleware/auditLog.js';
import { authMiddleware, requireAdmin } from '../middleware/auth.js';
import { APIError, ErrorCodes } from '../utils/errors.js';

const router = express.Router();
const PAGE_SIZE = 50;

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

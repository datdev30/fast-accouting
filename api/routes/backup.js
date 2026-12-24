import express from 'express';
import { EJSON } from 'bson';

import { BACKUP_COLLECTIONS } from '../db/models.js';
import { restoreTogether } from '../db/writeTogether.js';
import { isFirestore } from '../db/dataStore.js';
import { authMiddleware, requireAdmin } from '../middleware/auth.js';
import { moneyLock } from '../middleware/moneyLock.js';
import { APIError, ErrorCodes } from '../utils/errors.js';
import { verifyAdminPin } from '../utils/helpers.js';
import logger from '../utils/logger.js';
import { planRestore, restoreMismatches } from '../utils/restore.js';

const router = express.Router();

const badRequest = (message) => new APIError(message, 400, ErrorCodes.VALIDATION_ERROR);

/** Giờ Việt Nam dạng 20261215-083000 để đặt tên file. */
const fileStamp = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '-');

/** Đọc nội dung gửi lên thành { pin, collections }, báo lỗi nếu file không đúng dạng. */
function readBackup(body) {
    if (typeof body !== 'string' || !body) throw badRequest('Không nhận được nội dung file sao lưu');

    let pin;
    let backup;
    try {
        const parsed = JSON.parse(body);
        pin = parsed.pin;
        backup = EJSON.deserialize(parsed.backup, { relaxed: true });
    } catch {
        throw badRequest('File không đọc được, có thể đã bị hỏng hoặc bị sửa');
    }

    const collections = {};
    for (const name of Object.keys(BACKUP_COLLECTIONS)) {
        const docs = backup?.collections?.[name] ?? [];
        if (!Array.isArray(docs) || docs.some((doc) => doc?._id == null)) throw badRequest(`Phần "${name}" trong file không hợp lệ`);
        if (docs.length) collections[name] = docs;
    }
    if (!Object.keys(collections).length) throw badRequest('File này không phải bản sao lưu của FastAccounting hoặc không có dữ liệu');
    return { pin, collections };
}

// ADMIN: tải toàn bộ dữ liệu thành một file EJSON
router.get('/export', authMiddleware, requireAdmin, async (req, res, next) => {
    try {
        const collections = {};
        const counts = {};
        for (const [name, getModel] of Object.entries(BACKUP_COLLECTIONS)) {
            collections[name] = await getModel().find().lean();
            counts[name] = collections[name].length;
        }
        const filename = `fastaccounting-backup-${fileStamp()}.ejson.json`;
        logger.info('Backup exported', { counts, filename });

        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        res.send(EJSON.stringify({
            meta: { app: 'FastAccounting', format: 'ejson-bundle', created_at: new Date().toISOString(), counts },
            collections
        }, { relaxed: false }));
    } catch (error) {
        next(error);
    }
});

// ADMIN + PIN: khôi phục từ file. Nội dung gửi dạng text/plain để không vướng giới hạn 100kb của express.json
router.post('/import', authMiddleware, requireAdmin, express.text({ type: '*/*', limit: '50mb' }), moneyLock, async (req, res, next) => {
    try {
        const { pin, collections } = readBackup(req.body);
        await verifyAdminPin(pin, req.currentUser);
        if (isFirestore()) throw new APIError('Chưa hỗ trợ khôi phục khi dùng Firestore', 501, ErrorCodes.DATABASE_ERROR);

        // Kiểm tra hết các bảng trước, có xung đột thì dừng khi chưa ghi gì
        const existing = {};
        for (const name of new Set([...Object.keys(collections), 'transactions', 'payments'])) {
            existing[name] = await BACKUP_COLLECTIONS[name]().find().lean();
        }
        const plans = {};
        for (const [name, docs] of Object.entries(collections)) plans[name] = planRestore(name, docs, existing[name]);
        const conflicts = Object.values(plans).flatMap((plan) => plan.conflicts);
        if (conflicts.length) {
            const more = conflicts.length > 5 ? ` và ${conflicts.length - 5} mã khác` : '';
            throw new APIError(`Chưa khôi phục gì: ${conflicts.slice(0, 5).join(', ')}${more} đang thuộc về bản ghi khác trong hệ thống`, 409, ErrorCodes.ALREADY_EXISTS);
        }

        const mismatches = restoreMismatches(existing, collections, plans);
        if (mismatches.length) {
            const more = mismatches.length > 5 ? ` và ${mismatches.length - 5} khoản khác` : '';
            throw new APIError(`Chưa khôi phục gì: nhật ký trả tiền của khoản ${mismatches.slice(0, 5).join(', ')}${more} đã thay đổi sau ngày sao lưu. Hãy hủy các lần trả ghi sau ngày đó rồi khôi phục lại.`, 409, ErrorCodes.VALIDATION_ERROR);
        }

        await restoreTogether(Object.entries(plans).map(([name, { ops }]) => ({ model: BACKUP_COLLECTIONS[name](), ops })), req.moneyLock);
        const results = Object.fromEntries(Object.entries(plans).map(([name, { added, updated, kept }]) => [name, { added, updated, kept }]));

        logger.warn('Backup imported', { results, by: req.currentUser.username });
        res.json({ ok: true, results });
    } catch (error) {
        next(error);
    }
});

export default router;

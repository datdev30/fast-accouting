import { randomUUID } from 'node:crypto';
import { isFirestore } from '../db/dataStore.js';
import { getFirestore } from '../db/firestore.js';
import { getLockModel } from '../db/models.js';
import { APIError, ErrorCodes } from '../utils/errors.js';
import logger from '../utils/logger.js';

const KEY = 'money';
// Khóa tự hết hạn để máy chủ bị tắt giữa chừng không chặn mãi các lần ghi sau
const HOLD_MS = 60_000;
const WAIT_MS = 8_000;

/** Thử giữ khóa một lần, trả về true nếu giữ được. */
async function tryAcquire(owner) {
    const now = new Date();
    const lock = { owner, expires_at: new Date(now.getTime() + HOLD_MS) };

    if (isFirestore()) {
        const db = getFirestore();
        const ref = db.collection('locks').doc(KEY);
        return db.runTransaction(async (t) => {
            const held = (await t.get(ref)).data();
            if (held && new Date(held.expires_at.toDate?.() ?? held.expires_at) > now) return false;
            t.set(ref, lock);
            return true;
        });
    }

    try {
        // Khóa còn hạn thì không khớp điều kiện, upsert sẽ trùng _id và báo 11000
        await getLockModel().findOneAndUpdate({ _id: KEY, expires_at: { $lt: now } }, { $set: lock }, { upsert: true });
        return true;
    } catch (error) {
        if (error?.code === 11000) return false;
        throw error;
    }
}

/** Trả khóa nếu vẫn là của mình. */
export async function releaseMoneyLock(owner) {
    if (isFirestore()) {
        const db = getFirestore();
        const ref = db.collection('locks').doc(KEY);
        await db.runTransaction(async (t) => {
            if ((await t.get(ref)).data()?.owner === owner) t.delete(ref);
        });
        return;
    }
    await getLockModel().deleteOne({ _id: KEY, owner });
}

/** Chờ tới lượt rồi giữ khóa, trả về mã người giữ; chờ quá lâu thì báo lỗi. */
export async function acquireMoneyLock() {
    const owner = randomUUID();
    const deadline = Date.now() + WAIT_MS;
    while (!(await tryAcquire(owner))) {
        if (Date.now() > deadline) {
            throw new APIError('Đang có người khác ghi tiền. Vui lòng thử lại sau ít giây.', 409, ErrorCodes.VALIDATION_ERROR);
        }
        await new Promise((resolve) => setTimeout(resolve, 100 + Math.random() * 100));
    }
    return owner;
}

/**
 * Cho các thao tác ghi tiền chạy lần lượt, để không hai yêu cầu nào cùng tính trên một số nợ.
 * req.moneyLock là mã người giữ, để lúc ghi kiểm tra khóa vẫn còn là của yêu cầu này.
 * Khóa được trả trước khi gửi phản hồi, vì Vercel có thể dừng tiến trình ngay sau đó.
 * ponytail: một khóa cho cả hệ thống; nhiều người ghi cùng lúc tới mức phải chờ thì tách khóa theo khách.
 */
export async function moneyLock(req, res, next) {
    let owner;
    try {
        owner = await acquireMoneyLock();
    } catch (error) {
        return next(error);
    }
    req.moneyLock = owner;

    const sendJson = res.json.bind(res);
    res.json = (body) => {
        res.json = sendJson;
        releaseMoneyLock(owner)
            .catch((error) => logger.error('Money lock release failed', { error: error.message }))
            .then(() => sendJson(body));
        return res;
    };
    next();
}

/**
 * Ghi hoặc xóa nhiều bản ghi như một việc, dùng cho các route đã giữ khóa ghi tiền.
 * - D1: một transaction, kiểm tra còn giữ khóa ngay trong đó; lỗi thì không có gì được ghi.
 * - MongoDB, Firestore: làm lần lượt; ghi lỗi thì trả các bản ghi đã sửa về như trước.
 *   ponytail: hoàn tác bằng tay, không chống được việc tiến trình bị tắt giữa chừng.
 */
import { ObjectId } from 'bson';
import { APIError, ErrorCodes } from '../utils/errors.js';
import logger from '../utils/logger.js';
import { d1Batch } from './d1Client.js';
import { getDataStore } from './dataStore.js';
import { deleteStatement, markSaved, replaceStatement, saveStatement } from './d1ModelFactory.js';

const HOLDS_LOCK = `INSERT INTO "lock_guard" SELECT EXISTS (SELECT 1 FROM "locks" WHERE "_id" = 'money' AND "owner" = ?)`;
const ONE_ROW_CHANGED = { sql: 'INSERT INTO "lock_guard" SELECT changes()', params: [] };
const CLEAR_GUARD = { sql: 'DELETE FROM "lock_guard"', params: [] };

/** Chạy các câu lệnh trong một transaction; mất khóa hoặc có bản ghi cần sửa đã biến mất thì hủy hết. */
async function runGuarded(statements, lockOwner) {
    try {
        return await d1Batch([{ sql: HOLDS_LOCK, params: [lockOwner ?? null] }, ...statements, CLEAR_GUARD]);
    } catch (error) {
        if (/CHECK constraint failed: ok = 1/.test(error.message)) {
            throw new APIError('Dữ liệu vừa thay đổi. Vui lòng xem lại rồi xác nhận lại.', 409, ErrorCodes.VALIDATION_ERROR);
        }
        throw error;
    }
}

/**
 * Lưu nhiều document. Mỗi phần tử là { doc, set }: set là các trường cần đổi, bỏ trống nếu doc đã sẵn sàng để lưu.
 * Document mới tạo phải đứng cuối, vì khi hoàn tác nó không bị xóa.
 */
export async function saveTogether(writes, lockOwner) {
    if (getDataStore() === 'd1') {
        const statements = [];
        for (const { doc, set } of writes) {
            Object.assign(doc, set);
            const isNew = doc.isNew;
            const statement = await saveStatement(doc);
            if (statement) statements.push(statement, ...(isNew ? [] : [ONE_ROW_CHANGED]));
        }
        if (statements.length) await runGuarded(statements, lockOwner);
        writes.forEach(({ doc }) => markSaved(doc));
        return;
    }

    const touched = [];
    try {
        for (const { doc, set = {} } of writes) {
            const current = doc.toObject();
            touched.push({ doc, before: Object.fromEntries(Object.keys(set).map((key) => [key, current[key] ?? null])) });
            await Object.assign(doc, set).save();
        }
    } catch (error) {
        for (const { doc, before } of touched.reverse()) {
            if (!Object.keys(before).length) continue;
            try {
                await Object.assign(doc, before).save();
            } catch (undoError) {
                logger.error('Rollback failed', { id: doc._id, before, error: undoError.message });
            }
        }
        throw error;
    }
}

/** Xóa theo nhiều điều kiện [{ model, filter }], trả về số bản ghi đã xóa của từng điều kiện. */
export async function deleteTogether(deletes, lockOwner) {
    if (getDataStore() === 'd1') {
        const results = await runGuarded(deletes.map(({ model, filter }) => deleteStatement(model, filter)), lockOwner);
        return results.slice(1, -1).map((result) => result.changes);
    }
    const counts = [];
    for (const { model, filter } of deletes) counts.push((await model.deleteMany(filter)).deletedCount);
    return counts;
}

/** Bản sao lưu từ D1 có _id dạng chuỗi; đổi lại ObjectId ở những bảng MongoDB dùng kiểu này. */
const mongoId = (model, id) => (model.schema.paths._id.instance === 'ObjectId' && typeof id === 'string' && ObjectId.isValid(id) ? new ObjectId(id) : id);

/**
 * Ghi các lệnh do planRestore lập, mỗi phần tử là { model, ops }; drop thì xóa hết bản ghi của các bảng đó trước.
 * Với D1, lỗi ở một bản ghi thì mọi bảng giữ nguyên như trước khi khôi phục.
 */
export async function restoreTogether(tables, lockOwner, { drop = false } = {}) {
    if (getDataStore() === 'd1') {
        await runGuarded(tables.flatMap(({ model, ops }) => [
            ...(drop ? [deleteStatement(model, {})] : []),
            ...ops.map(({ replaceOne }) => replaceStatement(model, replaceOne.replacement)),
        ]), lockOwner);
        return;
    }
    for (const { model, ops } of tables) {
        // Xóa bản ghi chứ không drop bảng, để giữ các ràng buộc chống trùng mã
        if (drop) await model.collection.deleteMany({});
        const casted = ops.map(({ replaceOne: { replacement } }) => {
            const _id = mongoId(model, replacement._id);
            return { replaceOne: { filter: { _id }, replacement: { ...replacement, _id }, upsert: true } };
        });
        if (casted.length) await model.collection.bulkWrite(casted, { ordered: false });
    }
}

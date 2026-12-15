import { isMongoWriteForbidden } from './helpers.js';
import { getCurrentWorkingYear } from './workingYear.js';
import { getCounterModel } from '../db/models.js';

/** Cấp một mã kế tiếp. */
export async function getNextId(code, workingYear = null) {
    return (await getNextIds(code, workingYear, 1))[0];
}

/**
 * Cấp liền `count` mã kế tiếp.
 * - customer: global (`customer`)
 * - transaction, payment: theo năm làm việc (`transaction_2025`, …)
 */
export async function getNextIds(code, workingYear, count) {
    try {
        const Counter = getCounterModel();
        let counterCode = code;
        if (code === 'transaction' || code === 'payment') {
            const year = workingYear ?? (await getCurrentWorkingYear());
            counterCode = `${code}_${year}`;
        }

        if (!(await Counter.findOne({ code: counterCode }).lean())) {
            // Bootstrap transaction year counter from legacy unscoped once
            const legacy = code === 'transaction'
                ? await Counter.findOne({ code: 'transaction' }).lean()
                : null;
            try {
                await Counter.create({ code: counterCode, seq: legacy?.seq || 0 });
            } catch (error) {
                // Yêu cầu khác vừa tạo bộ đếm này thì dùng luôn
                if (error?.code !== 11000) throw error;
            }
        }

        // Tăng trong một lệnh để hai yêu cầu cùng lúc không nhận trùng mã
        const { seq: lastSeq } = await Counter.findOneAndUpdate({ code: counterCode }, { $inc: { seq: count } }, { new: true });

        const format = (seq) => {
            if (code === 'customer') return `KH${seq.toString().padStart(3, '0')}`;
            if (code === 'transaction') return `GD${seq.toString().padStart(4, '0')}`;
            if (code === 'payment') return `TT${counterCode.split('_')[1]}-${seq.toString().padStart(4, '0')}`;
            return `${code.toUpperCase()}${seq.toString().padStart(3, '0')}`;
        };
        return Array.from({ length: count }, (_, i) => format(lastSeq - count + 1 + i));
    } catch (error) {
        if (isMongoWriteForbidden(error)) {
            const err = new Error('Hệ thống đang ở chế độ chỉ đọc (read-only). Không thể cấp mã mới.');
            err.statusCode = 403;
            throw err;
        }
        throw error;
    }
}

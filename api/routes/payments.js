import { createHash } from 'node:crypto';
import express from 'express';
import { getPaymentModel, getTransactionModel } from '../db/models.js';
import { authMiddleware, requireAdmin, requireAdminOrSale } from '../middleware/auth.js';
import { moneyLock } from '../middleware/moneyLock.js';
import { paymentSchemas, validate } from '../middleware/validation.js';
import { getNextId } from '../utils/counter.js';
import { resolveCustomerId } from '../utils/customerHelpers.js';
import { APIError, ErrorCodes } from '../utils/errors.js';
import { verifyAdminPin } from '../utils/helpers.js';
import logger from '../utils/logger.js';
import { carriedTotals, comparePayments, linesByTransaction, replayPayments, txBalance, txKey, payableFrom } from '../utils/payments.js';

const router = express.Router();

const REOPENED = { status: 'OPEN', closed_at: null, final_interest: null, final_months: null, final_total: null, closed_by_payment: null };
const FIGURES = ['interest_paid', 'principal_paid', 'total_before', 'total_after', 'lines'];

const isoDay = (date) => new Date(date).toISOString().slice(0, 10);
const viDay = (date) => isoDay(date).split('-').reverse().join('/');
const vnToday = () => isoDay(Date.now() + 7 * 60 * 60 * 1000);
const money = (n) => Number(n).toLocaleString('vi-VN');
const pick = (obj, keys) => Object.fromEntries(keys.map((key) => [key, obj[key] ?? null]));
const badRequest = (message, code = ErrorCodes.VALIDATION_ERROR) => new APIError(message, 400, code);

async function findCustomer(id) {
    const customer = await resolveCustomerId(id);
    if (!customer) throw new APIError('Không tìm thấy khách hàng', 404, ErrorCodes.NOT_FOUND);
    const keys = [...new Set([customer.id, customer._id].filter(Boolean).map(String))];
    return { key: keys[0], keys };
}

/** Các số quyết định bảng phân bổ; dùng để biết một lần trả có thật sự đổi sau khi tính lại không. */
const lineFigures = (lines) => JSON.stringify(
    lines.map((l) => [l.transaction_id, l.principal_before, l.interest_before, l.months_since, l.interest_paid, l.principal_paid])
);

/** Các khoản có nợ trước khi trả, phần trừ lãi hoặc trừ gốc đổi giữa bảng cũ và bảng mới. */
function lineChanges(oldLines, newLines) {
    const paid = (line) => ({
        due: (line?.principal_before ?? 0) + (line?.interest_before ?? 0),
        interest_paid: line?.interest_paid ?? 0,
        principal_paid: line?.principal_paid ?? 0,
    });
    const ids = [...new Set([...oldLines, ...newLines].map((l) => l.transaction_id))];
    return ids.map((id) => {
        const before = oldLines.find((l) => l.transaction_id === id);
        const after = newLines.find((l) => l.transaction_id === id);
        return { transaction_id: id, content: (after ?? before).content, before: paid(before), after: paid(after) };
    }).filter((c) => ['due', 'interest_paid', 'principal_paid'].some((k) => c.before[k] !== c.after[k]));
}

/**
 * Tính trước toàn bộ ảnh hưởng của việc thêm, sửa hoặc hủy một lần trả, không ghi gì.
 * - entry: lần trả mới { amount, payment_date }, bỏ trống khi chỉ hủy
 * - replacesId: mã lần trả bị sửa hoặc hủy
 * - recalculate: tính lại mọi lần trả của khách theo dữ liệu giao dịch hiện tại
 * Các lần trả sau vị trí thay đổi được tính lại theo thứ tự.
 */
async function buildPlan({ customerId, entry, replacesId, recalculate = false }, workingYear, user) {
    if (entry && entry.payment_date > vnToday()) throw badRequest('Ngày trả không được ở tương lai', ErrorCodes.INVALID_DATE_RANGE);

    const Payment = getPaymentModel();
    const old = replacesId ? await Payment.findOne({ _id: replacesId, working_year: workingYear, voided_at: null }).lean() : null;
    if (replacesId && !old) throw new APIError('Không tìm thấy lần trả này hoặc nó đã bị hủy', 404, ErrorCodes.NOT_FOUND);

    const customer = await findCustomer(customerId ?? old.customer_id);
    if (old && old.customer_id !== customer.key) throw badRequest('Lần trả này không thuộc khách hàng đang chọn');

    const active = (await Payment.find({ customer_id: customer.key, working_year: workingYear, voided_at: null }).lean()).sort(comparePayments);
    const others = active.filter((p) => p !== old && p._id !== replacesId);

    // Sửa mà giữ nguyên ngày thì giữ chỗ cũ trong các lần trả cùng ngày
    const main = entry && {
        _id: null,
        amount: entry.amount,
        payment_date: new Date(`${entry.payment_date}T00:00:00Z`),
        order_at: old && isoDay(old.payment_date) === entry.payment_date ? new Date(old.order_at) : new Date(),
    };
    const anchors = [old, main].filter(Boolean);
    const kept = recalculate ? [] : others.filter((p) => anchors.every((a) => comparePayments(p, a) < 0));
    const later = others.filter((p) => !kept.includes(p));

    if (!recalculate && (old || later.length > 0) && user.role !== 'ADMIN') {
        throw new APIError('Chỉ quản trị viên được sửa, hủy hoặc ghi lần trả trước các lần đã có', 403, ErrorCodes.FORBIDDEN);
    }

    const recalculated = [...(old ? [old] : []), ...later];
    const recalculatedIds = new Set(recalculated.map((p) => p._id));
    const transactions = await getTransactionModel().find({ customer_id: { $in: customer.keys }, working_year: workingYear }).lean();
    const byKey = new Map(transactions.map((tx) => [txKey(tx), tx]));
    for (const payment of recalculated) {
        for (const line of payment.lines) {
            const tx = byKey.get(line.transaction_id);
            if ((line.interest_paid || line.principal_paid) && tx?.status === 'PAID' && !recalculatedIds.has(tx.closed_by_payment)) {
                throw new APIError(`Khoản ${line.transaction_id} đã được tất toán sau lần trả ngày ${viDay(payment.payment_date)}. Hãy chuyển khoản đó về chưa trả trước.`, 409, ErrorCodes.VALIDATION_ERROR);
            }
        }
    }

    const open = transactions
        .filter((tx) => tx.status === 'OPEN' || recalculatedIds.has(tx.closed_by_payment))
        .map((tx) => ({ ...tx, status: 'OPEN' }));
    const queue = [...later, ...(main ? [main] : [])].sort(comparePayments);
    const results = replayPayments(open, kept, queue);

    for (const { payment, allocation } of results) {
        const which = payment === main ? '' : `Lần trả ${money(payment.amount)} đ ngày ${viDay(payment.payment_date)}: `;
        if (allocation.lines.length === 0) {
            throw badRequest(which ? `${which}không còn khoản nợ nào để trừ. Hãy kiểm tra lại số tiền hoặc hủy lần đó.` : `Khách không có khoản nợ nào tính đến ngày ${viDay(payment.payment_date)}`);
        }
        if (allocation.unallocated > 0) {
            throw badRequest(`${which}${which ? 's' : 'S'}ố tiền trả lớn hơn số nợ đến ngày này (${money(allocation.total_before)} đ)`, ErrorCodes.INVALID_AMOUNT);
        }
    }

    const mainResult = results.find((r) => r.payment === main);
    const laterResults = results.filter((r) => r.payment !== main);
    const debtToday = (payments) => {
        const lineMap = linesByTransaction(payments);
        return open.reduce((sum, tx) => sum + txBalance(tx, lineMap[txKey(tx)]).total, 0);
    };
    const token = createHash('sha256').update(JSON.stringify([
        kept.map((p) => p._id),
        replacesId ?? null,
        results.map(({ payment, allocation }) => [payment._id, isoDay(payment.payment_date), payment.amount, lineFigures(allocation.lines)]),
    ])).digest('hex');

    const changedPayments = laterResults
        .filter(({ payment, allocation }) => lineFigures(payment.lines) !== lineFigures(allocation.lines))
        .map(({ payment, allocation }) => ({
            _id: payment._id,
            payment_date: payment.payment_date,
            amount: payment.amount,
            before: pick(payment, ['interest_paid', 'principal_paid']),
            after: pick(allocation, ['interest_paid', 'principal_paid']),
            lines: lineChanges(payment.lines, allocation.lines),
        }));
    const debtBefore = debtToday(active);
    const debtAfter = debtToday([...kept, ...results.map(({ payment, allocation }) => ({ ...payment, lines: allocation.lines }))]);

    return {
        customer,
        old,
        main,
        mainResult,
        laterResults,
        results,
        kept,
        open,
        byKey,
        preview: {
            ...mainResult?.allocation,
            later_count: main ? open.filter((tx) => isoDay(payableFrom(tx)) > entry.payment_date).length : 0,
            recalculated: changedPayments,
            debt_before: debtBefore,
            debt_after: debtAfter,
            stale: changedPayments.length > 0 || debtBefore !== debtAfter,
            token,
        },
    };
}

/**
 * Ghi kế hoạch đã duyệt: cập nhật các khoản, các lần trả sau, hủy lần cũ rồi tạo lần mới.
 * Lỗi giữa chừng thì trả các bản ghi đã sửa về như trước.
 * ponytail: hoàn tác bằng tay, không chống được việc tiến trình bị tắt giữa chừng; cần thì dùng transaction của DB.
 */
async function applyPlan(plan, { workingYear, user, note = '' }) {
    const Payment = getPaymentModel();
    const Transaction = getTransactionModel();
    const now = new Date();
    const username = user.username ?? null;
    const newId = plan.main ? await getNextId('payment', workingYear) : null;

    // Khoản nào hết nợ sau khi tính lại, nhờ lần trả nào
    const interestPaid = {};
    const closures = new Map();
    for (const payment of [...plan.kept, ...plan.results.map((r) => ({ ...r.payment, lines: r.allocation.lines }))]) {
        for (const line of payment.lines) {
            interestPaid[line.transaction_id] = (interestPaid[line.transaction_id] ?? 0) + line.interest_paid;
            if (line.closed) closures.set(line.transaction_id, { payment, months: line.months });
        }
    }

    const changes = [];
    for (const tx of plan.open) {
        const key = txKey(tx);
        const current = plan.byKey.get(key);
        const closure = closures.get(key);
        // final_interest là toàn bộ lãi khách đã trả, gồm cả phần trả ở năm cũ
        const finalInterest = (interestPaid[key] ?? 0) + carriedTotals(tx).interest;
        const set = closure ? {
            status: 'PAID',
            closed_at: closure.payment.payment_date,
            final_interest: finalInterest,
            final_months: closure.months,
            final_total: Number(tx.amount) + finalInterest,
            closed_by_payment: closure.payment._id ?? newId,
        } : REOPENED;
        if (!closure && current.status === 'OPEN') continue;
        changes.push({ model: Transaction, filter: { working_year: workingYear, $or: [{ id: key }, { _id: key }] }, before: pick(current, Object.keys(set)), set });
    }
    for (const { payment, allocation } of plan.laterResults) {
        if (lineFigures(payment.lines) === lineFigures(allocation.lines)) continue;
        const revision = { ...pick(payment, FIGURES), replaced_at: now, replaced_by: username, cause: plan.old?._id ?? newId ?? 'recalc' };
        const set = { ...pick(allocation, FIGURES), revisions: [...(payment.revisions ?? []), revision] };
        changes.push({ model: Payment, filter: { _id: payment._id }, before: { ...pick(payment, FIGURES), revisions: payment.revisions ?? [] }, set });
    }
    if (plan.old) {
        changes.push({ model: Payment, filter: { _id: plan.old._id }, before: { voided_at: null, voided_by: null }, set: { voided_at: now, voided_by: username } });
    }

    const touched = [];
    try {
        for (const change of changes) {
            const doc = await change.model.findOne(change.filter);
            if (!doc) throw new APIError('Dữ liệu vừa thay đổi. Vui lòng xem lại rồi xác nhận lại.', 409, ErrorCodes.VALIDATION_ERROR);
            touched.push({ doc, before: change.before });
            await Object.assign(doc, change.set).save();
        }
        if (!plan.main) return null;
        return await Payment.create({
            _id: newId,
            working_year: workingYear,
            customer_id: plan.customer.key,
            amount: plan.main.amount,
            payment_date: plan.main.payment_date,
            order_at: plan.main.order_at,
            note,
            ...pick(plan.mainResult.allocation, FIGURES),
            revisions: [],
            created_by: username,
            created_at: now,
            voided_at: null,
            voided_by: null,
            replaces: plan.old?._id ?? null,
        });
    } catch (error) {
        for (const { doc, before } of touched.reverse()) {
            try {
                await Object.assign(doc, before).save();
            } catch (undoError) {
                logger.error('Payment rollback failed', { id: doc._id, before, error: undoError.message });
            }
        }
        throw error;
    }
}

/** So mã của bản xem trước để con số được ghi đúng con số đã duyệt, và bấm gửi hai lần không bị ghi đôi. */
function assertApproved(plan, token) {
    if (plan.preview.token !== token) {
        throw new APIError('Công nợ vừa thay đổi. Vui lòng xem lại bảng phân bổ rồi xác nhận lại.', 409, ErrorCodes.VALIDATION_ERROR);
    }
}

const entryInput = ({ customer_id, amount, payment_date, replaces }) => ({ customerId: customer_id, entry: { amount, payment_date }, replacesId: replaces });

/** GET /api/payments?customer_id= — nhật ký trả tiền, gồm cả lần đã hủy. */
router.get('/', authMiddleware, validate(paymentSchemas.list), async (req, res, next) => {
    try {
        const customer = await findCustomer(req.query.customer_id);
        const rows = await getPaymentModel().find({ customer_id: customer.key, working_year: req.workingYear }).lean();
        res.json(rows.sort((a, b) => comparePayments(b, a) || new Date(b.created_at) - new Date(a.created_at)));
    } catch (error) {
        next(error);
    }
});

/** POST /api/payments/preview — tính thử khi thêm hoặc sửa, không ghi gì. */
router.post('/preview', authMiddleware, requireAdminOrSale, validate(paymentSchemas.preview), async (req, res, next) => {
    try {
        res.json((await buildPlan(entryInput(req.body), req.workingYear, req.currentUser)).preview);
    } catch (error) {
        next(error);
    }
});

/** POST /api/payments — ghi một lần trả; có replaces thì thay cho lần trả cũ đó. */
router.post('/', authMiddleware, requireAdminOrSale, validate(paymentSchemas.create), moneyLock, async (req, res, next) => {
    try {
        await verifyAdminPin(req.body.pin, req.currentUser);
        const plan = await buildPlan(entryInput(req.body), req.workingYear, req.currentUser);
        assertApproved(plan, req.body.token);
        const payment = await applyPlan(plan, { workingYear: req.workingYear, user: req.currentUser, note: req.body.note || '' });

        logger.info('Payment recorded', { paymentId: payment._id, customerId: payment.customer_id, amount: payment.amount, replaces: payment.replaces, recalculated: plan.preview.recalculated.length });
        res.status(201).json(payment);
    } catch (error) {
        if (error?.code === 11000) {
            return next(new APIError('Có người vừa ghi một lần trả khác. Vui lòng thử lại.', 409, ErrorCodes.ALREADY_EXISTS));
        }
        next(error);
    }
});

/** POST /api/payments/void/preview — xem trước ảnh hưởng của việc hủy một lần trả. */
router.post('/void/preview', authMiddleware, requireAdmin, validate(paymentSchemas.voidPreview), async (req, res, next) => {
    try {
        res.json((await buildPlan({ replacesId: req.body.id }, req.workingYear, req.currentUser)).preview);
    } catch (error) {
        next(error);
    }
});

/** POST /api/payments/void — hủy một lần trả và tính lại các lần sau nó. */
router.post('/void', authMiddleware, requireAdmin, validate(paymentSchemas.void), moneyLock, async (req, res, next) => {
    try {
        await verifyAdminPin(req.body.pin, req.currentUser);
        const plan = await buildPlan({ replacesId: req.body.id }, req.workingYear, req.currentUser);
        assertApproved(plan, req.body.token);
        await applyPlan(plan, { workingYear: req.workingYear, user: req.currentUser });

        logger.warn('Payment voided', { paymentId: req.body.id, customerId: plan.customer.key, recalculated: plan.preview.recalculated.length });
        res.json({ id: req.body.id, debt_after: plan.preview.debt_after });
    } catch (error) {
        next(error);
    }
});

/** POST /api/payments/delete — xóa hẳn một lần trả đã hủy, để dọn nhật ký. */
router.post('/delete', authMiddleware, requireAdmin, validate(paymentSchemas.remove), moneyLock, async (req, res, next) => {
    try {
        await verifyAdminPin(req.body.pin, req.currentUser);
        const Payment = getPaymentModel();
        const payment = await Payment.findOne({ _id: req.body.id, working_year: req.workingYear }).lean();
        if (!payment) throw new APIError('Không tìm thấy lần trả này', 404, ErrorCodes.NOT_FOUND);
        if (!payment.voided_at) throw new APIError('Chỉ xóa được lần trả đã hủy. Hãy hủy lần trả trước.', 409, ErrorCodes.VALIDATION_ERROR);
        if (await getTransactionModel().findOne({ working_year: req.workingYear, closed_by_payment: payment._id }).lean()) {
            throw new APIError('Lần trả này vẫn đang gắn với một khoản đã tất toán nên không xóa được.', 409, ErrorCodes.VALIDATION_ERROR);
        }
        await Payment.deleteOne({ _id: payment._id });

        logger.warn('Voided payment deleted', { paymentId: payment._id, customerId: payment.customer_id, amount: payment.amount, by: req.currentUser.username });
        res.json({ id: payment._id });
    } catch (error) {
        next(error);
    }
});

/** POST /api/payments/recalc/preview — tính thử lại toàn bộ nhật ký của khách theo giao dịch hiện tại; stale cho biết số đã ghi có lệch không. */
router.post('/recalc/preview', authMiddleware, validate(paymentSchemas.recalcPreview), async (req, res, next) => {
    try {
        res.json((await buildPlan({ customerId: req.body.customer_id, recalculate: true }, req.workingYear, req.currentUser)).preview);
    } catch (error) {
        next(error);
    }
});

/** POST /api/payments/recalc — ghi lại bảng phân bổ của mọi lần trả theo bản xem trước đã duyệt. */
router.post('/recalc', authMiddleware, requireAdmin, validate(paymentSchemas.recalc), moneyLock, async (req, res, next) => {
    try {
        await verifyAdminPin(req.body.pin, req.currentUser);
        const plan = await buildPlan({ customerId: req.body.customer_id, recalculate: true }, req.workingYear, req.currentUser);
        assertApproved(plan, req.body.token);
        await applyPlan(plan, { workingYear: req.workingYear, user: req.currentUser });

        logger.warn('Payments recalculated', { customerId: plan.customer.key, recalculated: plan.preview.recalculated.length, by: req.currentUser.username });
        res.json({ recalculated: plan.preview.recalculated.length, debt_after: plan.preview.debt_after });
    } catch (error) {
        next(error);
    }
});

export default router;

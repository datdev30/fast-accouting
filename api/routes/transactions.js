import express from 'express';
import { pipeline } from 'stream';
import { promisify } from 'util';

import mongoose, { Types } from 'mongoose';
import { getInterestConfigModel, getTransactionModel, getCustomerModel } from '../db/models.js';
import { getNextId, getNextIds } from '../utils/counter.js';
import { isFirestore } from '../db/dataStore.js';
import { carriedKey, carryTransaction } from '../utils/carryOver.js';
import { vnDay } from '../utils/interest.js';
import { interestToDate, txBalance, txKey, withCarried } from '../utils/payments.js';
import { buildSummary } from '../utils/summary.js';
import { verifyAdminPin } from '../utils/helpers.js';
import { authMiddleware, requireAdmin, requireAdminOrSale } from '../middleware/auth.js';
import { moneyLock } from '../middleware/moneyLock.js';
import { validate, transactionSchemas } from '../middleware/validation.js';
import { APIError, ErrorCodes } from '../utils/errors.js';
import logger from '../utils/logger.js';
import { buildCustomerIdResolver, calculateCustomerDebt, loadPaymentLines, resolveCustomerId } from '../utils/customerHelpers.js';
import multer from 'multer';
import { deleteDriveFile, downloadDriveFileStream, getDriveAccountDebugInfo, getDriveEnvDebugContext, uploadTransactionImageToDrive } from '../utils/drive.js';

const router = express.Router();
router.use(authMiddleware);
const pipelineAsync = promisify(pipeline);

function buildTransactionLookupQuery(idParam, workingYear = null) {
    // Transaction schema uses `_id: Mixed` (PROD may store business key in `_id`, e.g. "GD0001").
    // So we can safely query `_id` as a string without ObjectId casting issues.
    const or = [{ id: idParam }, { _id: idParam }];
    const query = { $or: or };
    if (workingYear != null) query.working_year = workingYear;
    return query;
}

/** Ngày tất toán không được trước ngày khoản nợ được tạo hoặc trước lần trả gần nhất của nó. */
function assertAfterLastPayment(tx, lines, date) {
    const day = new Date(date).toISOString().slice(0, 10);
    const lastLine = withCarried(tx, lines).at(-1);
    const last = lastLine && new Date(lastLine.payment_date);
    const reason = day < new Date(tx.transaction_date).toISOString().slice(0, 10)
        ? 'ngày giao dịch'
        : last && day < last.toISOString().slice(0, 10) && 'ngày của lần trả trước gần nhất';
    if (reason) {
        throw new APIError(`Ngày thanh toán không được nhỏ hơn ${reason} (giao dịch ${txKey(tx)})`, 400, ErrorCodes.INVALID_DATE_RANGE);
    }
}

const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
        fileSize: 5 * 1024 * 1024 // 5MB
    }
});

const handleTransactionImageUpload = (req, res, next) => {
    upload.single('image')(req, res, (err) => {
        if (!err) return next();

        if (err.code === 'LIMIT_FILE_SIZE') {
            return res.status(413).json({ error: 'Ảnh quá dung lượng (tối đa 5MB)' });
        }

        return res.status(400).json({ error: err.message || 'Upload ảnh không hợp lệ' });
    });
};

/**
 * POST /api/transactions/:id/image
 * Upload/replace transaction image (stored in Google Drive)
 */
router.post('/:id/image', authMiddleware, handleTransactionImageUpload, async (req, res, next) => {
    try {
        const tx = await getTransactionModel().findOne(buildTransactionLookupQuery(req.params.id, req.workingYear));
        if (!tx) {
            throw new APIError('Transaction not found', 404, ErrorCodes.NOT_FOUND);
        }

        const file = req.file;
        if (!file) {
            throw new APIError('Missing image file (field name: image)', 400, ErrorCodes.VALIDATION_ERROR);
        }

        if (!file.mimetype || !file.mimetype.startsWith('image/')) {
            throw new APIError('File phải là hình ảnh', 400, ErrorCodes.VALIDATION_ERROR);
        }

        const driveFileId = await uploadTransactionImageToDrive({
            buffer: file.buffer,
            mimeType: file.mimetype,
            originalName: file.originalname,
            transactionId: tx.id ?? String(tx._id)
        });

        if (!driveFileId) {
            throw new APIError('Upload to Drive failed', 500, ErrorCodes.DRIVE_ERROR);
        }

        tx.image_drive_file_id = driveFileId;
        tx.image_mime_type = file.mimetype;
        tx.image_original_name = file.originalname;
        tx.image_uploaded_at = new Date();
        await tx.save();

        return res.json({
            ok: true,
            image_drive_file_id: tx.image_drive_file_id,
            image_mime_type: tx.image_mime_type,
            image_original_name: tx.image_original_name,
            image_uploaded_at: tx.image_uploaded_at
        });
    } catch (error) {
        logger.error('Upload transaction image error', { 
            error: error.message, 
            transactionId: req.params.id,
            code: error?.code
        });

        const driveDebug = process.env.NODE_ENV === 'development' || process.env.DRIVE_DEBUG === '1';
        const driveAccount = driveDebug
            ? await getDriveAccountDebugInfo().catch(() => null)
            : null;

        const driveErrorDetails = driveDebug
            ? {
                drive_error: {
                    message: error?.message,
                    code: error?.code,
                    reason: error?.errors?.[0]?.reason,
                    domain: error?.errors?.[0]?.domain,
                    errors: error?.errors
                },
                drive_env: await getDriveEnvDebugContext(),
                drive_account: driveAccount
            }
            : {};

        // googleapis errors often have `code`
        if (error?.code === 403) {
            const reason = error?.errors?.[0]?.reason;
            const domain = error?.errors?.[0]?.domain;

            if (reason === 'storageQuotaExceeded' || domain === 'usageLimits') {
                throw new APIError(
                    'Google Drive storage quota exceeded (check Drive storage, folder permissions, and OAuth account).',
                    502,
                    ErrorCodes.DRIVE_QUOTA_EXCEEDED,
                    driveErrorDetails
                );
            }

            throw new APIError(
                'Drive permission denied (check folder sharing/permissions for service account)',
                502,
                ErrorCodes.DRIVE_PERMISSION_DENIED,
                driveErrorDetails
            );
        }
        if (error?.code === 404) {
            throw new APIError(
                'Drive folder/file not found (check DRIVE_TRANSACTION_IMAGES_FOLDER_ID)',
                502,
                ErrorCodes.DRIVE_ERROR,
                driveErrorDetails
            );
        }

        // OAuth: refresh token hết hạn / bị thu hồi
        const msg = String(error?.message || '');
        const isInvalidGrant = /invalid_grant|expired|revoked|invalid.*token/i.test(msg) ||
            error?.response?.data?.error === 'invalid_grant';
        const finalMessage = isInvalidGrant
            ? 'Refresh token OAuth không còn hợp lệ. Chạy lại script drive-oauth-generate-refresh-token.js để lấy token mới.'
            : error.message;

        throw new APIError(finalMessage, 500, ErrorCodes.DRIVE_ERROR, driveErrorDetails);
    }
});

/**
 * GET /api/transactions/:id/image
 * Stream transaction image from Google Drive
 */
router.get('/:id/image', authMiddleware, async (req, res, next) => {
    try {
        const tx = await getTransactionModel().findOne(buildTransactionLookupQuery(req.params.id, req.workingYear));
        if (!tx) {
            throw new APIError('Transaction not found', 404, ErrorCodes.NOT_FOUND);
        }

        if (!tx.image_drive_file_id) {
            throw new APIError('Transaction has no image', 404, ErrorCodes.NOT_FOUND);
        }

        const driveResp = await downloadDriveFileStream(tx.image_drive_file_id);

        const contentType = tx.image_mime_type || driveResp?.headers?.['content-type'] || 'application/octet-stream';
        res.setHeader('Content-Type', contentType);

        try {
            await pipelineAsync(driveResp.data, res);
        } catch (streamErr) {
            logger.error('Drive stream error', { 
                error: streamErr.message, 
                transactionId: req.params.id,
                stack: streamErr.stack 
            });
            if (!res.headersSent) {
                return res.status(502).json({ error: 'Failed to download image from Drive' });
            }
            try { res.end(); } catch (_) { /* ignore */ }
        }
    } catch (error) {
        logger.error('Get transaction image error', { 
            error: error.message, 
            transactionId: req.params.id,
            code: error?.code
        });

        const driveDebug = process.env.NODE_ENV === 'development' || process.env.DRIVE_DEBUG === '1';
        const driveAccount = driveDebug
            ? await getDriveAccountDebugInfo().catch(() => null)
            : null;

        const driveErrorDetails = driveDebug
            ? {
                drive_error: {
                    message: error?.message,
                    code: error?.code,
                    reason: error?.errors?.[0]?.reason,
                    domain: error?.errors?.[0]?.domain,
                    errors: error?.errors
                },
                drive_env: await getDriveEnvDebugContext(),
                drive_account: driveAccount
            }
            : {};

        // googleapis errors often have `code`
        if (error?.code === 404) {
            throw new APIError('Image not found on Drive', 404, ErrorCodes.NOT_FOUND, driveErrorDetails);
        }
        if (error?.code === 403) {
            const reason = error?.errors?.[0]?.reason;
            const domain = error?.errors?.[0]?.domain;

            if (reason === 'storageQuotaExceeded' || domain === 'usageLimits') {
                throw new APIError(
                    'Google Drive storage quota exceeded (check Drive storage, file permissions, and OAuth account).',
                    502,
                    ErrorCodes.DRIVE_QUOTA_EXCEEDED,
                    driveErrorDetails
                );
            }

            throw new APIError(
                'Drive permission denied (check folder sharing/permissions)',
                502,
                ErrorCodes.DRIVE_PERMISSION_DENIED,
                driveErrorDetails
            );
        }

        next(error);
    }
});

/**
 * DELETE /api/transactions/:id/image
 * Remove transaction image (clears DB fields; attempts to delete Drive file)
 */
router.delete('/:id/image', authMiddleware, async (req, res, next) => {
    try {
        const tx = await getTransactionModel().findOne(buildTransactionLookupQuery(req.params.id, req.workingYear));
        if (!tx) {
            throw new APIError('Transaction not found', 404, ErrorCodes.NOT_FOUND);
        }

        const fileId = tx.image_drive_file_id;
        if (!fileId) {
            return res.json({ ok: true, removed: false });
        }

        // Khoản đồng bộ sang năm mới dùng chung ảnh với khoản gốc, chỉ xóa file khi không còn khoản nào dùng
        const users = await getTransactionModel().find({ image_drive_file_id: fileId }).lean();
        const driveDeleted = users.length > 1 ? false : await deleteDriveFile(fileId);

        tx.image_drive_file_id = null;
        tx.image_mime_type = null;
        tx.image_original_name = null;
        tx.image_uploaded_at = null;
        await tx.save();

        return res.json({ ok: true, removed: true, drive_deleted: driveDeleted });
    } catch (error) {
        logger.error('Delete transaction image error', { 
            error: error.message, 
            transactionId: req.params.id
        });
        next(error);
    }
});

/**
 * GET /api/transactions/drive-status
 * Kiểm tra cấu hình Drive (chỉ trả về boolean, không lộ secret). Cần đăng nhập.
 */
router.get('/drive-status', authMiddleware, async (req, res) => {
    try {
        const ctx = await getDriveEnvDebugContext();
        const ok = !!(ctx.folderId_present && ctx.oauth_client_id_present && ctx.oauth_client_secret_present && ctx.oauth_refresh_token_present);
        return res.json({ drive_configured: ok, ...ctx });
    } catch (e) {
        return res.json({ drive_configured: false, error: String(e?.message || e) });
    }
});

/** Các khoản chưa trả của năm liền trước mà năm này chưa có bản sao, kèm khách và số còn nợ. */
async function loadCarryOver(toYear) {
    const fromYear = toYear - 1;
    const Transaction = getTransactionModel();
    const [open, current, customers, lineMap] = await Promise.all([
        Transaction.find({ working_year: fromYear, status: 'OPEN' }).sort({ transaction_date: 1 }).lean(),
        Transaction.find({ working_year: toYear }).lean(),
        getCustomerModel().find({}).lean(),
        loadPaymentLines({ working_year: fromYear }),
    ]);
    const copied = new Set(current.map((tx) => tx.carried_from).filter(Boolean));
    const resolve = buildCustomerIdResolver(customers);
    const names = Object.fromEntries(customers.map((c) => [resolve[String(c.id ?? c._id).trim()], c.name]));
    const pending = open.filter((tx) => !copied.has(carriedKey(tx))).map((tx) => {
        const rawId = String(tx.customer_id ?? '').trim();
        const customerId = resolve[rawId] ?? rawId;
        return { tx, lines: lineMap[txKey(tx)], customerId, customerName: names[customerId] ?? 'Không xác định' };
    });
    return { fromYear, pending, copiedCount: open.length - pending.length };
}

/**
 * GET /api/transactions/carry-over
 * Xem trước các khách có khoản chưa trả ở năm trước để đồng bộ sang năm đang làm việc
 */
router.get('/carry-over', authMiddleware, requireAdmin, async (req, res, next) => {
    try {
        const { fromYear, pending, copiedCount } = await loadCarryOver(req.workingYear);
        const byCustomer = {};
        for (const { tx, lines, customerId, customerName } of pending) {
            const row = byCustomer[customerId] ??= { id: customerId, name: customerName, count: 0, total: 0 };
            row.count += 1;
            row.total += txBalance(tx, lines).total;
        }
        res.json({
            from_year: fromYear,
            to_year: req.workingYear,
            copied_count: copiedCount,
            customers: Object.values(byCustomer).sort((a, b) => b.total - a.total)
        });
    } catch (error) {
        next(error);
    }
});

/**
 * POST /api/transactions/carry-over
 * Tạo bản sao các khoản chưa trả của những khách được chọn; khoản gốc giữ nguyên
 */
router.post('/carry-over', authMiddleware, requireAdmin, validate(transactionSchemas.carryOver), moneyLock, async (req, res, next) => {
    try {
        const { to_year: toYear, customer_ids: customerIds } = req.body;
        if (toYear !== req.workingYear) {
            throw new APIError('Năm làm việc vừa được đổi. Vui lòng mở lại bảng đồng bộ.', 409, ErrorCodes.VALIDATION_ERROR);
        }
        if (isFirestore()) throw new APIError('Chưa hỗ trợ đồng bộ khi dùng Firestore', 501, ErrorCodes.DATABASE_ERROR);

        const chosen = new Set(customerIds);
        const rows = (await loadCarryOver(toYear)).pending.filter((row) => chosen.has(row.customerId));
        if (rows.length === 0) {
            throw new APIError('Các khoản này đã được đồng bộ hoặc đã trả xong', 409, ErrorCodes.VALIDATION_ERROR);
        }

        const ids = await getNextIds('transaction', toYear, rows.length);
        await getTransactionModel().insertMany(rows.map(({ tx, lines, customerId }, i) => carryTransaction(tx, lines, { id: ids[i], year: toYear, customerId })));

        logger.info('Transactions carried over', { toYear, count: rows.length, by: req.currentUser.username });
        res.status(201).json({ count: rows.length, customer_count: new Set(rows.map((row) => row.customerId)).size });
    } catch (error) {
        next(error);
    }
});

/**
 * POST /api/transactions
 * Create new transaction
 */
router.post('/', validate(transactionSchemas.create), async (req, res, next) => {
    try {
        const { customer_id, type, amount, content, transaction_date } = req.body;

        const year = req.workingYear;

        // Validate customer exists (trong năm làm việc hiện tại)
        const customer = await resolveCustomerId(customer_id, year);
        if (!customer) {
            throw new APIError('Customer not found', 404, ErrorCodes.NOT_FOUND);
        }

        // Validate interest config exists
        const interestConfig = await getInterestConfigModel().findOne({ code: type });
        if (!interestConfig) {
            throw new APIError('Invalid transaction type', 404, ErrorCodes.INVALID_TRANSACTION_TYPE);
        }

        // Snapshot interest rate
        const rateSnapshot = interestConfig.rate_per_month;

        // Generate custom ID (scoped by working year)
        const newId = await getNextId('transaction', year);

        const transaction = new (getTransactionModel())({
            id: newId,
            working_year: year,
            customer_id: customer.id ?? customer._id,
            type,
            amount,
            content,
            transaction_date: transaction_date || vnDay(),
            interest_rate_snapshot: rateSnapshot
        });

        await transaction.save();

        logger.info('Transaction created', { 
            transactionId: newId, 
            customerId: customer_id,
            amount,
            type 
        });

        res.status(201).json(transaction);
    } catch (error) {
        next(error);
    }
});

/**
 * GET /api/transactions
 * Get transactions with filters and calculated interest
 */
router.get('/', async (req, res, next) => {
    try {
        const { customer_id, start_date, end_date } = req.query;
        const year = req.workingYear;

        // Build query — luôn lọc theo năm làm việc (không theo năm lịch ngày GD)
        let query = { working_year: year };

        if (customer_id) {
            // Check if customer_id is a custom ID (KHxxx) or MongoDB _id
            if (typeof customer_id === 'string' && customer_id.startsWith('KH')) {
                query.customer_id = customer_id;
            } else if (Types.ObjectId.isValid(customer_id)) {
                // If it's a valid MongoDB ObjectId, find the customer and use their custom ID
                const customer = await getCustomerModel().findOne({ _id: customer_id });
                if (customer) {
                    const raw = customer.toObject({ virtuals: false });
                    query.customer_id = raw.id?.trim();
                } else {
                    // If no customer found by ID, maybe it's a custom ID that doesn't start with KH (unlikely)
                    query.customer_id = customer_id.trim();
                }
            } else {
                query.customer_id = customer_id.trim();
            }
        }

        if (start_date) {
            query.transaction_date = { ...query.transaction_date, $gte: new Date(start_date) };
        }

        if (end_date) {
            query.transaction_date = { ...query.transaction_date, $lte: new Date(end_date) };
        }

        const transactions = await getTransactionModel().find(query).sort({ transaction_date: -1 });

        // Get unique customer IDs (normalize + drop empty)
        const custIds = [...new Set(
            transactions
                .map(tx => (tx.customer_id ?? '').toString().trim())
                .filter(Boolean)
        )];

        // Fetch customers trong cùng năm làm việc
        // PROD can store the business key in `_id` (e.g., "KH001") instead of `id`.
        const customers = custIds.length
            ? await getCustomerModel().find({
                $or: [{ id: { $in: custIds } }, { _id: { $in: custIds } }]
            })
            : [];

        const custMap = {};
        customers.forEach(c => {
            const idKey = (c.id ?? '').toString().trim();
            const mongoKey = (c._id ?? '').toString().trim();
            if (idKey) custMap[idKey] = c;
            if (mongoKey) custMap[mongoKey] = c;
        });

        // Build results with interest calculation
        const now = vnDay();
        const lineMap = await loadPaymentLines({ working_year: year });
        const results = transactions.map(tx => {
            const txObj = tx.toObject();
            const txCustId = tx.customer_id?.trim();
            txObj._id = tx.id ?? txObj._id;
            txObj.customer = txCustId;

            // Add customer name
            if (txCustId && custMap[txCustId]) {
                txObj.customer_name = custMap[txCustId].name;
            } else {
                txObj.customer_name = 'Unknown';
            }

            // Calculate interest
            if (tx.status === 'OPEN') {
                txObj.interest_calculation = interestToDate(tx, lineMap[txKey(tx)], now);
            } else if (tx.status === 'PAID') {
                txObj.interest_calculation = {
                    months: tx.final_months || 0,
                    rounded_interest: tx.final_interest || 0
                };
            } else {
                txObj.interest_calculation = null;
            }
            txObj.balance = txBalance(tx, lineMap[txKey(tx)], now);

            return txObj;
        });

        res.json(results);
    } catch (error) {
        next(error);
    }
});

/**
 * PATCH /api/transactions/:id
 * Update transaction
 */
router.patch('/:id', validate(transactionSchemas.update), moneyLock, async (req, res, next) => {
    try {
        const { customer_id, type, amount, content, transaction_date, status, closed_at } = req.body;

        const tx = await getTransactionModel().findOne(buildTransactionLookupQuery(req.params.id, req.workingYear));

        if (!tx) {
            throw new APIError('Transaction not found', 404, ErrorCodes.NOT_FOUND);
        }

        const lines = (await loadPaymentLines({ working_year: tx.working_year }))[txKey(tx)] ?? [];
        const sameDay = (a, b) => new Date(a).toISOString().slice(0, 10) === new Date(b).toISOString().slice(0, 10);

        // Khoản đã có lần trả: được đổi số tiền và ngày (rồi bấm Tính lại ở nhật ký), không đổi khách hay loại.
        const locked = withCarried(tx, lines).length > 0;
        const carried = (tx.carried_lines ?? []).length > 0;
        if (locked) {
            const changedKey = (type !== undefined && type !== tx.type) || (customer_id !== undefined && customer_id !== tx.customer_id);
            const changedMoney = (amount !== undefined && amount !== tx.amount)
                || (transaction_date !== undefined && !sameDay(transaction_date, tx.transaction_date));
            if (changedKey || (carried && changedMoney)) {
                throw new APIError(carried
                    ? 'Khoản này có lần trả ở năm làm việc cũ nên không đổi được khách, số tiền, loại hay ngày.'
                    : 'Khoản này đã có lần trả trước nên không đổi được khách hay loại. Hãy hủy lần trả trước.', 409, ErrorCodes.VALIDATION_ERROR);
            }
            const principalPaid = lines.reduce((sum, line) => sum + line.principal_paid, 0);
            if (amount !== undefined && amount < principalPaid) {
                throw new APIError(`Số tiền mới nhỏ hơn phần gốc khách đã trả (${principalPaid.toLocaleString('vi-VN')}). Hãy sửa hoặc hủy lần trả trước.`, 409, ErrorCodes.VALIDATION_ERROR);
            }
            const firstPaid = lines[0] && new Date(lines[0].payment_date);
            if (transaction_date !== undefined && firstPaid && new Date(transaction_date).toISOString().slice(0, 10) > firstPaid.toISOString().slice(0, 10)) {
                throw new APIError(`Ngày mới sau lần trả ngày ${firstPaid.toISOString().slice(0, 10).split('-').reverse().join('/')} đã trừ vào khoản này. Hãy sửa hoặc hủy lần trả đó trước.`, 409, ErrorCodes.VALIDATION_ERROR);
            }
        }
        if (tx.closed_by_payment) {
            if (status === 'OPEN' || (closed_at && !sameDay(closed_at, tx.closed_at))) {
                throw new APIError('Khoản này đã hết nợ nhờ một lần trả. Muốn mở lại, hãy hủy lần trả đó trong nhật ký trả tiền.', 409, ErrorCodes.VALIDATION_ERROR);
            }
            if (content !== undefined) tx.content = content;
            if (amount !== undefined && amount > 0) tx.amount = amount;
            if (transaction_date !== undefined) tx.transaction_date = new Date(transaction_date);
            await tx.save();
            return res.json(tx);
        }

        // Update type (and snapshot rate)
        if (type !== undefined && !locked) {
            const interestConfig = await getInterestConfigModel().findOne({ code: type });
            if (!interestConfig) {
                throw new APIError('Invalid transaction type', 404, ErrorCodes.INVALID_TRANSACTION_TYPE);
            }
            tx.type = type;
            tx.interest_rate_snapshot = interestConfig.rate_per_month;
        }

        // Update customer
        if (customer_id !== undefined && !locked) {
            const customer = await getCustomerModel().findOne({
                $or: [{ id: customer_id }, { _id: customer_id }]
            });
            if (!customer) {
                throw new APIError('Customer not found', 404, ErrorCodes.NOT_FOUND);
            }
            tx.customer_id = customer.id ?? customer_id;
        }

        // Update amount
        if (amount !== undefined) {
            if (isNaN(amount) || amount <= 0) {
                throw new APIError('Giá trị tiền không hợp lệ', 400, ErrorCodes.INVALID_AMOUNT);
            }
            tx.amount = amount;
        }

        // Update content
        if (content !== undefined) {
            tx.content = content;
        }

        // Update transaction date
        if (transaction_date !== undefined) {
            tx.transaction_date = new Date(transaction_date);
            if (isNaN(tx.transaction_date.getTime())) {
                throw new APIError('Ngày giao dịch không hợp lệ', 400, ErrorCodes.VALIDATION_ERROR);
            }
        }

        // Handle status change
        const newStatus = status !== undefined ? status : tx.status;
        const statusChanged = newStatus !== tx.status;

        if (newStatus === 'OPEN') {
            if (statusChanged) {
                // Clear all payment-related fields when switching to OPEN
                tx.status = 'OPEN';
                tx.closed_at = null;
                tx.final_interest = null;
                tx.final_months = null;
                tx.final_total = null;
            }
            // If closed_at is explicitly set to null in request, ensure it's cleared
            if (closed_at === null) {
                tx.closed_at = null;
            }
        } else if (newStatus === 'PAID') {
            // Determine payment date
            let targetPaymentDate;

            if (closed_at !== undefined && closed_at !== null) {
                targetPaymentDate = new Date(closed_at);
            } else if (tx.closed_at) {
                targetPaymentDate = tx.closed_at;
            } else {
                targetPaymentDate = vnDay();
            }

            if (isNaN(targetPaymentDate.getTime())) {
                throw new APIError('Ngày thanh toán không hợp lệ', 400, ErrorCodes.VALIDATION_ERROR);
            }

            // Normalize dates to start of day for consistent comparison and calculation
            const normalizedPaymentDate = new Date(targetPaymentDate);
            normalizedPaymentDate.setUTCHours(0, 0, 0, 0);
            
            const txDateNormalized = new Date(tx.transaction_date);
            txDateNormalized.setUTCHours(0, 0, 0, 0);

            if (normalizedPaymentDate < txDateNormalized) {
                throw new APIError(
                    'Ngày thanh toán không được nhỏ hơn ngày giao dịch',
                    400,
                    ErrorCodes.INVALID_DATE_RANGE
                );
            }
            assertAfterLastPayment(tx, lines, targetPaymentDate);

            // Calculate interest from transaction_date to payment_date
            // Both dates are normalized to start of day for consistent day-based calculation
            const calc = interestToDate(tx, lines, normalizedPaymentDate, txDateNormalized);

            tx.status = 'PAID';
            tx.closed_at = normalizedPaymentDate;
            tx.final_interest = calc.rounded_interest;
            tx.final_months = calc.months;
            tx.final_total = tx.amount + calc.rounded_interest;
        }

        await tx.save();

        logger.info('Transaction updated', { 
            transactionId: tx.id || tx._id,
            customerId: tx.customer_id,
            status: tx.status
        });

        res.json(tx);
    } catch (error) {
        next(error);
    }
});

/**
 * POST /api/transactions/bulk-pay
 * Bulk payment for all OPEN transactions of a customer
 */
router.post('/bulk-pay', authMiddleware, requireAdminOrSale, moneyLock, async (req, res, next) => {
    try {
        const { customer_id, payment_date, pin } = req.body;

        // Verify user PIN (ADMIN or SALE)
        await verifyAdminPin(pin, req.currentUser);

        // Find OPEN transactions trong năm làm việc hiện tại
        const transactions = await getTransactionModel().find({
            customer_id,
            status: 'OPEN',
            working_year: req.workingYear
        });

        if (transactions.length === 0) {
            return res.json({ message: 'Không có giao dịch nào cần thanh toán', count: 0 });
        }

        // Parse payment_date and normalize to start of day (UTC, like stored dates)
        // This ensures consistent date comparison and interest calculation
        const paymentDateObj = new Date(payment_date);
        if (!payment_date || isNaN(paymentDateObj.getTime())) {
            throw new APIError('Ngày thanh toán không hợp lệ', 400, ErrorCodes.VALIDATION_ERROR);
        }
        
        // Normalize to start of day to ensure consistent date comparison
        // Set to 00:00:00 UTC
        const normalizedPaymentDate = new Date(paymentDateObj);
        normalizedPaymentDate.setUTCHours(0, 0, 0, 0);
        
        // Kiểm tra hết trước khi ghi, để lỗi ở một khoản không làm các khoản khác bị đóng dở dang.
        const lineMap = await loadPaymentLines({ working_year: req.workingYear });
        for (const tx of transactions) assertAfterLastPayment(tx, lineMap[txKey(tx)], paymentDateObj);

        let count = 0;
        const totalTransactions = transactions.length;

        for (const tx of transactions) {
            // Normalize transaction_date to start of day for comparison and calculation
            const txDateNormalized = new Date(tx.transaction_date);
            txDateNormalized.setUTCHours(0, 0, 0, 0);
            
            if (normalizedPaymentDate < txDateNormalized) {
                throw new APIError(
                    `Ngày thanh toán không được nhỏ hơn ngày giao dịch (giao dịch ${tx.id || tx._id})`,
                    400,
                    ErrorCodes.INVALID_DATE_RANGE
                );
            }
            
            // Check if transaction is still OPEN (race condition protection)
            // Reload from DB to ensure we have the latest status
            const currentTx = await getTransactionModel().findById(tx._id);
            if (!currentTx) {
                logger.warn('Transaction not found during bulk pay', { 
                    transactionId: tx.id || tx._id
                });
                continue; // Skip if not found (may have been deleted)
            }
            
            if (currentTx.status !== 'OPEN') {
                logger.warn('Transaction already paid during bulk pay', { 
                    transactionId: tx.id || tx._id,
                    currentStatus: currentTx.status 
                });
                continue; // Skip if already paid (race condition)
            }
            
            // Calculate interest from transaction_date to payment_date
            // Both dates are normalized to start of day for consistent day-based calculation
            const calc = interestToDate(currentTx, lineMap[txKey(currentTx)], normalizedPaymentDate, txDateNormalized);

            currentTx.status = 'PAID';
            currentTx.closed_at = normalizedPaymentDate;
            currentTx.final_interest = calc.rounded_interest;
            currentTx.final_months = calc.months;
            currentTx.final_total = currentTx.amount + calc.rounded_interest;

            // Save transaction - only count if save is successful
            await currentTx.save();
            count++;
        }

        // If no transactions were successfully paid, return appropriate message
        if (count === 0) {
            if (totalTransactions === 0) {
                return res.json({ message: 'Không có giao dịch nào cần thanh toán', count: 0 });
            } else {
                // All transactions were already paid (race condition)
                return res.json({ 
                    message: 'Tất cả giao dịch đã được thanh toán trước đó', 
                    count: 0 
                });
            }
        }

        logger.info('Bulk payment completed', { 
            customer_id, 
            totalTransactions,
            successCount: count,
            paymentDate: payment_date 
        });

        res.json({ 
            message: `Đã thanh toán thành công ${count} giao dịch`, 
            count 
        });
    } catch (error) {
        next(error);
    }
});

/**
 * POST /api/transactions/delete-secure
 * Xóa một hoặc nhiều giao dịch sau khi nhập PIN.
 * Có khoản nào không xóa được thì không xóa khoản nào.
 */
router.post('/delete-secure', authMiddleware, requireAdmin, (req, res, next) => {
    // App Android bản cũ gửi `id` thay cho `ids`
    const { id, ids = [id], pin } = req.body;
    req.body = { ids, pin };
    next();
}, validate(transactionSchemas.deleteSecure), moneyLock, async (req, res, next) => {
    const { ids, pin } = req.body;

    try {
        await verifyAdminPin(pin, req.currentUser);

        const filter = {
            working_year: req.workingYear,
            $or: [{ id: { $in: ids } }, { _id: { $in: ids } }]
        };
        const txs = await getTransactionModel().find(filter).lean();
        if (txs.length < ids.length) {
            throw new APIError('Có giao dịch không còn tồn tại. Hãy tải lại trang rồi thử lại.', 404, ErrorCodes.NOT_FOUND);
        }

        const lines = await loadPaymentLines({ working_year: req.workingYear });
        const paid = txs.filter((tx) => lines[txKey(tx)]);
        if (paid.length) {
            const list = paid.slice(0, 5)
                .map((tx) => `${new Date(tx.transaction_date).toLocaleDateString('vi-VN', { timeZone: 'UTC' })} (${Number(tx.amount).toLocaleString('vi-VN')})`)
                .join(', ');
            throw new APIError(
                `Chưa xóa khoản nào, vì có khoản đã trả trước một phần: ${list}${paid.length > 5 ? ` và ${paid.length - 5} khoản khác` : ''}. Hãy hủy lần trả trước hoặc bỏ chọn khoản đó.`,
                409,
                ErrorCodes.VALIDATION_ERROR
            );
        }

        await getTransactionModel().deleteMany(filter);

        res.json({ message: `Đã xóa ${txs.length} giao dịch`, count: txs.length });
    } catch (error) {
        logger.error('Delete transaction error', {
            error: error.message,
            transactionIds: ids,
            stack: error.stack
        });
        next(error);
    }
});

/**
 * GET /api/transactions/reports/monthly-count?year=2024
 * Số lượng giao dịch theo từng tháng trong năm
 */
router.get('/reports/monthly-count', async (req, res, next) => {
    try {
        const calendarYear = parseInt(req.query.year, 10) || vnDay().getUTCFullYear();
        const start = new Date(calendarYear, 0, 1);
        const end = new Date(calendarYear, 11, 31, 23, 59, 59, 999);

        const agg = await getTransactionModel().aggregate([
            {
                $match: {
                    working_year: req.workingYear,
                    transaction_date: { $gte: start, $lte: end }
                }
            },
            { $group: { _id: { $month: '$transaction_date' }, count: { $sum: 1 } } },
            { $sort: { _id: 1 } }
        ]);

        const map = {};
        agg.forEach((r) => { map[r._id] = r.count; });

        const labels = ['T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'T8', 'T9', 'T10', 'T11', 'T12'];
        const result = labels.map((label, i) => ({
            month: i + 1,
            label,
            count: map[i + 1] || 0
        }));

        res.json(result);
    } catch (error) {
        next(error);
    }
});

/**
 * GET /api/transactions/reports/summary
 * Số liệu màn Tổng quan (năm làm việc hiện tại)
 */
router.get('/reports/summary', async (req, res, next) => {
    try {
        const [customers, transactions, lineMap] = await Promise.all([
            getCustomerModel().find({}).lean(),
            getTransactionModel().find({ working_year: req.workingYear }).lean(),
            loadPaymentLines({ working_year: req.workingYear }),
        ]);
        res.json(buildSummary(customers, transactions, vnDay(), lineMap));
    } catch (error) {
        next(error);
    }
});

/**
 * GET /api/transactions/reports/debt
 * Debt report for all customers
 */
router.get('/reports/debt', async (req, res, next) => {
    try {
        const [customers, transactions, lineMap] = await Promise.all([
            getCustomerModel().find({}).lean(),
            getTransactionModel().find({ working_year: req.workingYear }).lean(),
            loadPaymentLines({ working_year: req.workingYear }),
        ]);

        const txByCustomerId = {};
        for (const tx of transactions) {
            const key = (tx?.customer_id ?? '').toString().trim();
            if (!key) continue;
            if (!txByCustomerId[key]) txByCustomerId[key] = [];
            txByCustomerId[key].push(tx);
        }

        const now = vnDay();
        const reports = customers.map(customer => {
            const customId = (customer?.id ?? '').toString().trim();
            const mongoId = (customer?._id ?? '').toString().trim();
            const customerKey = customId || mongoId;

            const customerTxs = customerKey ? (txByCustomerId[customerKey] || []) : [];

            const debt = calculateCustomerDebt(customerTxs, now, lineMap);

            return {
                customer_id: customerKey,
                customer_name: customer.name,
                total_principal: Math.round(debt.lifetimePrincipal * 100) / 100,
                total_interest: Math.round(debt.lifetimeInterest * 100) / 100,
                total_debt: debt.totalDebt,
                total_collected: Math.round(debt.collected * 100) / 100,
                transaction_count: customerTxs.length
            };
        });

        res.json(reports);
    } catch (error) {
        next(error);
    }
});

export default router;

/**
 * Customer helper functions
 * Centralized logic for customer ID resolution and debt calculation
 */

import { getCustomerModel, getPaymentModel } from '../db/models.js';
import { vnDay } from './interest.js';
import { carriedTotals, linesByTransaction, txBalance, txKey } from './payments.js';

/**
 * Resolve customer ID (global — không theo năm làm việc)
 */
export async function resolveCustomerId(customerId) {
    if (!customerId) return null;

    const id = String(customerId).trim();
    const CustomerModel = getCustomerModel();
    const customer = await CustomerModel.findOne({
        $or: [{ id }, { _id: id }]
    });

    return customer;
}

/**
 * Dòng phân bổ của các lần trả còn hiệu lực, gom theo mã giao dịch.
 * Query phải có working_year vì mã giao dịch chỉ duy nhất trong một năm.
 */
export async function loadPaymentLines(query) {
    return linesByTransaction(await getPaymentModel().find({ ...query, voided_at: null }).lean());
}

/**
 * Build customer ID resolver map
 * Maps both custom ID and MongoDB _id to unified key
 */
export function buildCustomerIdResolver(customers) {
    const idResolver = {};

    customers.forEach(c => {
        const rawCustomId = c?.id;
        const customId = rawCustomId !== null && rawCustomId !== undefined
            ? String(rawCustomId).trim()
            : null;

        const mongoId = c?._id !== null && c?._id !== undefined
            ? String(c._id).trim()
            : null;

        const key = customId || mongoId;
        if (!key) return;

        if (customId) idResolver[customId] = key;
        if (mongoId) idResolver[mongoId] = key;
    });

    return idResolver;
}

/**
 * Calculate total debt for a customer
 */
export function calculateCustomerDebt(transactions, asOfDate = vnDay(), lineMap = {}) {
    let lifetimePrincipal = 0;
    let lifetimeInterest = 0;
    let collected = 0;

    for (const tx of transactions) {
        const balance = txBalance(tx, lineMap[txKey(tx)], asOfDate);
        const isOpen = tx.status === 'OPEN';

        // Phần đã thu ở năm cũ không tính vào năm này
        const carried = carriedTotals(tx);

        lifetimePrincipal += Number(tx.amount || 0) - carried.principal;
        lifetimeInterest += balance.interest + (isOpen ? balance.prepaid.interest : 0) - carried.interest;
        collected += (isOpen ? balance.prepaid.total : balance.total) - carried.total;
    }

    const totalPayment = lifetimePrincipal + lifetimeInterest;
    const totalRemaining = totalPayment - collected;
    const totalDebt = Math.round(totalRemaining * 100) / 100;

    return {
        lifetimePrincipal,
        lifetimeInterest,
        collected,
        totalDebt,
        totalPayment
    };
}

/**
 * Get customer status flags
 */
export function getCustomerStatus(transactions) {
    const hasHistory = transactions.length > 0;
    const hasOpenDebt = transactions.some(tx => tx.status === 'OPEN');
    const isPaidInFull = hasHistory && !hasOpenDebt;

    return {
        hasHistory,
        hasOpenDebt,
        isPaidInFull
    };
}

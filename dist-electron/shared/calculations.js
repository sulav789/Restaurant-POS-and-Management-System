"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.roundMoney = roundMoney;
exports.toPaisa = toPaisa;
exports.formatNpr = formatNpr;
exports.calculateOrderTotals = calculateOrderTotals;
/**
 * Round monetary amount to 2 decimal places (paisa precision).
 */
function roundMoney(value) {
    return Math.round((value + Number.EPSILON) * 100) / 100;
}
/**
 * Convert monetary amount to integer paisa for exact equality comparisons.
 */
function toPaisa(value) {
    return Math.round(value * 100);
}
function formatNpr(amount) {
    const rounded = roundMoney(amount);
    return `NPR ${rounded.toLocaleString('en-NP', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    })}`;
}
/**
 * Calculate order subtotal, service charge, discount, and final payable amount.
 * Discount is capped at subtotal + service charge so total never goes negative.
 * No automatic tax calculations are performed.
 */
function calculateOrderTotals(input) {
    const subtotal = roundMoney(Math.max(0, input.subtotal));
    const scPercent = input.serviceChargeEnabled ? Math.max(0, input.serviceChargePercent) : 0;
    const serviceChargeAmount = roundMoney((subtotal * scPercent) / 100);
    const gross = roundMoney(subtotal + serviceChargeAmount);
    let discountAmount = 0;
    if (input.discountType === 'percent') {
        const pct = Math.min(100, Math.max(0, input.discountValue));
        discountAmount = roundMoney((gross * pct) / 100);
    }
    else if (input.discountType === 'fixed') {
        discountAmount = roundMoney(Math.min(gross, Math.max(0, input.discountValue)));
    }
    const totalAmount = roundMoney(Math.max(0, gross - discountAmount));
    return {
        subtotal,
        serviceChargePercent: scPercent,
        serviceChargeAmount,
        discountType: input.discountType,
        discountValue: input.discountType === 'none' ? 0 : roundMoney(Math.max(0, input.discountValue)),
        discountAmount,
        totalAmount
    };
}
//# sourceMappingURL=calculations.js.map
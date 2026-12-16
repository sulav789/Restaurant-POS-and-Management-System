import type { DiscountType } from './types';

/**
 * Round monetary amount to 2 decimal places (paisa precision).
 */
export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Convert monetary amount to integer paisa for exact equality comparisons.
 */
export function toPaisa(value: number): number {
  return Math.round(value * 100);
}

export function formatNpr(amount: number): string {
  const rounded = roundMoney(amount);
  return `NPR ${rounded.toLocaleString('en-NP', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })}`;
}

export interface OrderTotalsInput {
  subtotal: number;
  serviceChargeEnabled: boolean;
  serviceChargePercent: number;
  discountType: DiscountType;
  discountValue: number;
}

export interface OrderTotalsResult {
  subtotal: number;
  serviceChargePercent: number;
  serviceChargeAmount: number;
  discountType: DiscountType;
  discountValue: number;
  discountAmount: number;
  totalAmount: number;
}

/**
 * Calculate order subtotal, service charge, discount, and final payable amount.
 * Discount is capped at subtotal + service charge so total never goes negative.
 * No automatic tax calculations are performed.
 */
export function calculateOrderTotals(input: OrderTotalsInput): OrderTotalsResult {
  const subtotal = roundMoney(Math.max(0, input.subtotal));
  const scPercent = input.serviceChargeEnabled ? Math.max(0, input.serviceChargePercent) : 0;
  const serviceChargeAmount = roundMoney((subtotal * scPercent) / 100);
  const gross = roundMoney(subtotal + serviceChargeAmount);

  let discountAmount = 0;
  if (input.discountType === 'percent') {
    const pct = Math.min(100, Math.max(0, input.discountValue));
    discountAmount = roundMoney((gross * pct) / 100);
  } else if (input.discountType === 'fixed') {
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

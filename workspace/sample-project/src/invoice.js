'use strict';

const { calculateSubtotal, applyDiscount, calculateTax, roundMoney } = require('./pricing');

/**
 * Build a complete invoice from customer details and line items.
 * @param {{customer: string, items: Array<{description: string, unitPrice: number, quantity: number}>,
 *          discountPercent?: number, taxRatePercent?: number}} input
 */
function createInvoice(input) {
  if (!input || typeof input.customer !== 'string' || input.customer.trim() === '') {
    throw new TypeError('customer is required');
  }
  const items = input.items || [];
  const discountPercent = input.discountPercent ?? 0;
  const taxRatePercent = input.taxRatePercent ?? 0;

  const subtotal = calculateSubtotal(items);
  const afterDiscount = applyDiscount(subtotal, discountPercent);
  const tax = calculateTax(afterDiscount, taxRatePercent);

  return {
    customer: input.customer.trim(),
    lines: items.map((item) => ({
      description: item.description,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      lineTotal: roundMoney(item.unitPrice * item.quantity),
    })),
    subtotal,
    discount: roundMoney(subtotal - afterDiscount),
    taxableAmount: afterDiscount,
    tax,
    total: roundMoney(afterDiscount + tax),
  };
}

module.exports = { createInvoice };

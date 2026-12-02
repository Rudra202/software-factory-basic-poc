'use strict';

/**
 * Pricing rules for the invoice calculator.
 * All money values are rounded to 2 decimal places.
 */

function roundMoney(amount) {
  return Math.round((amount + Number.EPSILON) * 100) / 100;
}

function assertNumber(value, name) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new TypeError(`${name} must be a finite number`);
  }
}

/** Sum of unitPrice * quantity for every line item. */
function calculateSubtotal(items) {
  if (!Array.isArray(items)) {
    throw new TypeError('items must be an array');
  }
  const total = items.reduce((sum, item) => {
    assertNumber(item.unitPrice, 'unitPrice');
    assertNumber(item.quantity, 'quantity');
    if (item.unitPrice < 0 || item.quantity < 0) {
      throw new RangeError('unitPrice and quantity must not be negative');
    }
    return sum + item.unitPrice * item.quantity;
  }, 0);
  return roundMoney(total);
}

/** Apply a percentage discount (0-100) to an amount. */
function applyDiscount(amount, percent) {
  assertNumber(amount, 'amount');
  assertNumber(percent, 'percent');
  if (percent < 0 || percent > 100) {
    throw new RangeError('discount percent must be between 0 and 100');
  }
  return roundMoney(amount * (1 - percent / 100));
}

/** Tax owed on an amount for a given rate (e.g. 18 for 18%). */
function calculateTax(amount, ratePercent) {
  assertNumber(amount, 'amount');
  assertNumber(ratePercent, 'ratePercent');
  if (ratePercent < 0) {
    throw new RangeError('tax rate must not be negative');
  }
  return roundMoney(amount * (ratePercent / 100));
}

module.exports = { roundMoney, calculateSubtotal, applyDiscount, calculateTax };

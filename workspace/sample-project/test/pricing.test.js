'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { calculateSubtotal, applyDiscount, calculateTax, roundMoney } = require('../src/pricing');

test('roundMoney rounds to 2 decimal places', () => {
  assert.equal(roundMoney(1.005), 1.01);
  assert.equal(roundMoney(2.344), 2.34);
});

test('calculateSubtotal sums price x quantity', () => {
  const items = [
    { unitPrice: 10, quantity: 3 },
    { unitPrice: 2.5, quantity: 4 },
  ];
  assert.equal(calculateSubtotal(items), 40);
});

test('calculateSubtotal of an empty list is 0', () => {
  assert.equal(calculateSubtotal([]), 0);
});

test('calculateSubtotal rejects negative quantities', () => {
  assert.throws(() => calculateSubtotal([{ unitPrice: 5, quantity: -1 }]), RangeError);
});

test('applyDiscount applies a percentage discount', () => {
  assert.equal(applyDiscount(200, 10), 180);
  assert.equal(applyDiscount(99.99, 25), 74.99);
});

test('applyDiscount with 0% returns the same amount', () => {
  assert.equal(applyDiscount(150, 0), 150);
});

test('applyDiscount rejects percentages above 100', () => {
  assert.throws(() => applyDiscount(100, 150), RangeError);
});

test('calculateTax computes tax for a rate', () => {
  assert.equal(calculateTax(100, 18), 18);
  assert.equal(calculateTax(59.99, 5), 3);
});

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createInvoice } = require('../src/invoice');
const { formatCurrency, formatInvoice } = require('../src/format');

const sampleInput = {
  customer: 'Acme Corp',
  items: [
    { description: 'Consulting hours', unitPrice: 120, quantity: 10 },
    { description: 'Support plan', unitPrice: 300, quantity: 1 },
  ],
  discountPercent: 10,
  taxRatePercent: 18,
};

test('createInvoice calculates subtotal, discount, tax and total', () => {
  const invoice = createInvoice(sampleInput);
  assert.equal(invoice.subtotal, 1500);
  assert.equal(invoice.discount, 150);
  assert.equal(invoice.taxableAmount, 1350);
  assert.equal(invoice.tax, 243);
  assert.equal(invoice.total, 1593);
});

test('createInvoice produces one line per item', () => {
  const invoice = createInvoice(sampleInput);
  assert.equal(invoice.lines.length, 2);
  assert.equal(invoice.lines[0].lineTotal, 1200);
});

test('createInvoice requires a customer', () => {
  assert.throws(() => createInvoice({ items: [] }), TypeError);
});

test('formatCurrency formats US dollars', () => {
  assert.equal(formatCurrency(1234.5), '$1,234.50');
});

test('formatInvoice includes the total', () => {
  const text = formatInvoice(createInvoice(sampleInput));
  assert.match(text, /TOTAL:\s+\$1,593\.00/);
});

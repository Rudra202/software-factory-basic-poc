#!/usr/bin/env node
'use strict';

// Small demo entry point: prints an example invoice.
const { createInvoice, formatInvoice } = require('./index');

const invoice = createInvoice({
  customer: 'Acme Corp',
  items: [
    { description: 'Consulting hours', unitPrice: 120, quantity: 10 },
    { description: 'Support plan', unitPrice: 299.99, quantity: 1 },
  ],
  discountPercent: 10,
  taxRatePercent: 18,
});

process.stdout.write(formatInvoice(invoice) + '\n');

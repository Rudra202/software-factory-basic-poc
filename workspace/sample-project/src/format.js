'use strict';

/** Format a number as currency, e.g. 1234.5 -> "$1,234.50". */
function formatCurrency(amount, currency = 'USD', locale = 'en-US') {
  return new Intl.NumberFormat(locale, { style: 'currency', currency }).format(amount);
}

/** Render an invoice object as plain text. */
function formatInvoice(invoice, currency = 'USD') {
  const money = (value) => formatCurrency(value, currency);
  const lines = invoice.lines.map(
    (line) => `  ${line.description.padEnd(24)} ${String(line.quantity).padStart(3)} x ${money(line.unitPrice)} = ${money(line.lineTotal)}`
  );
  return [
    `Invoice for: ${invoice.customer}`,
    ...lines,
    `  Subtotal: ${money(invoice.subtotal)}`,
    `  Discount: -${money(invoice.discount)}`,
    `  Tax:      ${money(invoice.tax)}`,
    `  TOTAL:    ${money(invoice.total)}`,
  ].join('\n');
}

module.exports = { formatCurrency, formatInvoice };

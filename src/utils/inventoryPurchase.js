import Decimal from 'decimal.js-light';
import { normalizeBarcode } from './productDuplicate.js';
import { dayKey } from './reporting.js';

export function scanProducts(products, input) {
  const code = normalizeBarcode(input);
  return code ? products.filter(p => p.is_active !== false && !p.is_deleted && normalizeBarcode(p.barcode) === code) : [];
}

export function purchaseLine(p) {
  return {
    product_id: p.id, item_name: p.itname || p.name, barcode: p.barcode,
    quantity: 1, batch_number: '', expiry_date: '', rate: p.purcrate ?? p.purchase_rate ?? '',
    gst_percent: p.gst_percent ?? p.gst ?? 0
  };
}

const valid = value => /^(?:\d+\.?\d*|\.\d+)$/.test(String(value)) && Number(value) < 1e12;
const precision = (value, decimals, limit) => valid(value) && Number(value) < limit &&
  new Decimal(value).decimalPlaces() <= decimals;
export const purchaseFiscalYear = value => {
  const date = dayKey(value);
  return date ? Number(date.slice(0, 4)) - (Number(date.slice(5, 7)) < 4 ? 1 : 0) : null;
};

const money = value => value.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

export function purchaseTotals(rows, payment) {
  let subtotal = new Decimal(0);
  let gst = new Decimal(0);
  let error = '';
  const items = rows.map(row => {
    const {quantity, rate, gst_percent} = row;
    if (!precision(quantity, 3, 1e9) || Number(quantity) <= 0 || !precision(rate, 2, 1e10) || !precision(gst_percent, 2, 101) || Number(gst_percent) > 100) {
      error = 'Use positive quantities (up to 3 decimals), and rates/GST with up to 2 decimals.';
      return {...row, gst_amount: 0, total: 0};
    }
    const base = money(new Decimal(quantity).times(rate));
    const tax = money(base.times(gst_percent).div(100));
    subtotal = subtotal.plus(base);
    gst = gst.plus(tax);
    return {...row, gst_amount: tax.toNumber(), total: base.plus(tax).toNumber()};
  });
  const total = subtotal.plus(gst);
  const paid = valid(payment) ? new Decimal(payment) : new Decimal(0);
  if (total.gte(1e12) || gst.gte(1e10)) error = 'Invoice amount is too large.';
  if (!valid(payment) || !money(paid).eq(paid) || paid.gt(total)) {
    error ||= 'Enter a payment between zero and the invoice total, up to two decimal places.';
  }
  return {items, error, subtotal: subtotal.toNumber(), totalGst: gst.toNumber(),
    total: total.toNumber(), balance: total.minus(paid).toNumber()};
}

export function purchaseError(form, totals, suppliers, products, purchases, today = dayKey(new Date())) {
  if (!suppliers.some(s => String(s.id) === form.supplier_id && s.is_active !== false && !s.is_deleted)) return 'Select an active supplier.';
  const invoice = form.invoice_number.trim().toLowerCase();
  const year = purchaseFiscalYear(form.invoice_date);
  if (!invoice || invoice.length > 50 || year === null) return 'Enter an invoice number (up to 50 characters) and a valid date.';
  if (purchases.some(p => !p.is_deleted && String(p.supplier_id) === form.supplier_id &&
    String(p.invoice_number ?? '').trim().toLowerCase() === invoice &&
    purchaseFiscalYear(p.invoice_date) === year)) return 'Invoice already recorded for this supplier in this financial year.';
  if (totals.items.length < 1 || totals.items.length > 500) return 'Add between 1 and 500 invoice lines.';
  const ids = new Set(products.filter(p => p.id != null && p.is_active !== false && !p.is_deleted).map(p => String(p.id)));
  const seen = new Set();
  for (const item of totals.items) {
    if (!ids.has(String(item.product_id))) return 'An item is unavailable. Review the invoice.';
    const batch = (item.batch_number ?? '').trim();
    if (batch.length > 60) return 'Batch number must be 60 characters or fewer.';
    const key = String(item.product_id) + ':' + batch.toLowerCase();
    if (seen.has(key)) return 'Same item and batch already added. Update its quantity instead.';
    seen.add(key);
    if (item.expiry_date && (!dayKey(item.expiry_date) || item.expiry_date < form.invoice_date || item.expiry_date <= today)) {
      return 'Expiry must be after today and cannot be before the invoice date.';
    }
  }
  return totals.error;
}

export function purchaseSaveMessage(message) {
  return ({
    DUPLICATE_PURCHASE_INVOICE: 'This supplier invoice is already recorded for this financial year. No stock was added again.',
    DUPLICATE_PURCHASE_BATCH: 'Same item and batch already added. Update its quantity instead.',
    INVALID_PURCHASE_EXPIRY: 'Expiry must be after today and cannot be before the invoice date.',
    INVALID_PURCHASE_TOTALS: 'The invoice totals changed or are too large. Review the quantities, rates and GST.',
    INVALID_PURCHASE_PRODUCT: 'A product is no longer active in this store. Reload the catalog before trying again.',
    INVALID_PURCHASE_STOCK_TOTAL: 'The new stock balance exceeds the supported quantity.',
    INVALID_PURCHASE_SUPPLIER: 'The selected supplier is not available in this store.',
    PURCHASE_NOT_AUTHORIZED: 'Only an authorized admin or manager can record a purchase.',
    POS_RETRY_NOT_AUTHORIZED: 'Your login is not authorized for this store. Sign in again.'
  })[message] || 'Could not confirm the purchase. Your draft is still here. Check Purchase History before retrying.';
}

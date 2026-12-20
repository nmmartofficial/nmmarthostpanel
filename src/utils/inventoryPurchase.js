import Decimal from 'decimal.js-light';
import { normalizeBarcode } from './productDuplicate.js';
import { dayKey } from './reporting.js';

export function scanProducts(products, input) {
  const code = normalizeBarcode(input);
  return code ? products.filter(p => p.is_active !== false && normalizeBarcode(p.barcode) === code) : [];
}

export function purchaseLine(p) {
  return {
    product_id: p.id, item_name: p.itname || p.name, barcode: p.barcode,
    quantity: 1, rate: p.purcrate ?? p.purchase_rate ?? '',
    gst_percent: p.gst_percent ?? p.gst ?? 0
  };
}

const valid = value => /^(?:\d+\.?\d*|\.\d+)$/.test(String(value)) && Number(value) < 1e12;
const money = value => value.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

export function purchaseTotals(rows, payment) {
  let subtotal = new Decimal(0);
  let gst = new Decimal(0);
  let error = '';
  const items = rows.map(row => {
    const {quantity, rate, gst_percent} = row;
    if (![quantity, rate, gst_percent].every(valid) || Number(quantity) <= 0 || Number(gst_percent) > 100) {
      error = 'Enter positive quantities, non-negative rates and GST from 0 to 100%.';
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
  if (total.gte(1e12)) error = 'Invoice amount is too large.';
  if (!valid(payment) || !money(paid).eq(paid) || paid.gt(total)) {
    error ||= 'Enter a payment between zero and the invoice total, up to two decimal places.';
  }
  return {items, error, subtotal: subtotal.toNumber(), totalGst: gst.toNumber(),
    total: total.toNumber(), balance: total.minus(paid).toNumber()};
}

export function purchaseError(form, totals, suppliers, products, purchases) {
  if (!suppliers.some(s => String(s.id) === form.supplier_id)) return 'Select a supplier.';
  const invoice = form.invoice_number.trim().toLowerCase();
  if (!invoice || !dayKey(form.invoice_date)) return 'Enter invoice number and date.';
  if (purchases.some(p => String(p.supplier_id) === form.supplier_id &&
    String(p.invoice_number ?? '').trim().toLowerCase() === invoice)) return 'Invoice already recorded for this supplier.';
  if (!totals.items.length) return 'Add at least one item.';
  const ids = new Set(products.filter(p => p.id != null && p.is_active !== false).map(p => String(p.id)));
  for (const item of totals.items) {
    if (!ids.delete(String(item.product_id))) return 'Duplicate or unavailable product. Review the items.';
  }
  return totals.error;
}

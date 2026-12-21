import { calcBillTotals, getCartUnitPrice } from './calculations.js';

export function availableUnits(product) {
  if (!product || product.is_active === false) return 0;
  const raw = product.stock ?? product.opstock;
  const units = Number(raw);
  return Number.isFinite(units) && units > 0 ? Math.floor(units) : 0;
}

export function scannedProduct(products, code) {
  const value = String(code ?? '').trim();
  const matches = value ? products.filter(p => p.is_active !== false &&
    String(p.barcode ?? '').trim() === value) : [];
  if (matches.length !== 1) throw new Error(matches.length
    ? 'Multiple items use this barcode. Ask staff for help.' : 'Barcode not found.');
  const product = matches[0];
  if (product.id == null || getCartUnitPrice(product) == null) throw new Error('Price unavailable. Ask staff for help.');
  if (!availableUnits(product)) throw new Error('Item out of stock.');
  return product;
}

export function reviewCart(rows, products, config) {
  const catalog = new Map(products.map(p => [String(p.id), p]));
  let error = '';
  const cart = rows.map(row => {
    const product = catalog.get(String(row.id));
    if (!Number.isSafeInteger(row.quantity) || row.quantity < 1 || row.quantity > availableUnits(product)) {
      error = 'Stock changed. Reduce or remove unavailable items.';
    }
    if (getCartUnitPrice(product ?? {}) == null) error = 'Price unavailable. Remove the item or ask staff.';
    return {...(product || row), quantity: row.quantity};
  });
  const mode = config.find(r => r.key === 'pos_gst_pricing_mode' && r.is_active !== false)?.value;
  const bill = calcBillTotals({cart, gstPricingMode: String(mode ?? '').trim().toLowerCase()});
  if (cart.length && (bill.taxError || bill.billingError)) error ||= 'Check store GST settings and item tax rates.';
  return {cart, bill, error};
}

import { buildBarcodeIndex, resolveBarcodeMatch } from '../../utils/pos/barcodeHelpers.js';
import { getCartUnitPrice } from '../../utils/pos/calculations.js';
import { readCounterQuantity } from './counterKeypad.js';

const header = value => String(value ?? '').trim().toLowerCase();
export function parseCounterSheet(rows, products) {
  if (!Array.isArray(rows) || rows.length < 2) throw new Error('Add at least one data row below Barcode and Qty.');
  if (rows.length > 501) throw new Error('Import up to 500 rows at a time.');
  const names = rows[0].map(header);
  const barcode = names.indexOf('barcode');
  const quantity = names.findIndex(value => value === 'qty' || value === 'quantity');
  if (barcode < 0 || quantity < 0) throw new Error('The first row must include Barcode and Qty columns.');
  const index = buildBarcodeIndex(products);
  return rows.slice(1).flatMap((row,i) => {
    if (!row.some(value => String(value ?? '').trim())) return [];
    const code = String(row[barcode] ?? '').trim();
    const qty = readCounterQuantity(row[quantity]);
    const { status, product } = resolveBarcodeMatch(index,code);
    const error = !code ? 'Missing barcode'
      : qty === null ? 'Enter a positive quantity (up to 3 decimals)'
      : status === 'ambiguous' ? 'More than one product matches'
      : status !== 'match' || product.is_active === false || product.is_deleted ? 'Active product not found'
      : getCartUnitPrice(product) === null ? 'Sale rate not configured' : '';
    return [{ line:i+2,code,qty,productId:product?.id, name:product?.itname || product?.name || '',error }];
  });
}

export function mergeCounterImport(cart, approvedRows, products, allowNegativeStock) {
  const byId = new Map(products.map(product => [String(product.id),product]));
  const next = [...cart];
  for (const row of approvedRows.filter(item => !item.error)) {
    const product = byId.get(String(row.productId));
    const p = next.findIndex(item => String(item.id) === String(row.productId));
    if (!product || product.is_active === false || product.is_deleted ||
        String(product.barcode ?? '').trim() !== row.code || getCartUnitPrice(product) === null) {
      throw new Error('Catalog changed. Reopen the import to validate these rows again.');
    }
    const total = Math.round((Number(next[p]?.quantity || 0) + row.qty)*1000)/1000;
    if (!readCounterQuantity(String(total))) throw new Error('Combined quantity is outside the supported range.');
    if (!allowNegativeStock && product.stock != null && total > Number(product.stock)) {
      throw new Error(`Insufficient stock for ${row.name}. No rows were added.`);
    }
    if (p >= 0) next[p] = {...next[p],quantity:total};
    else next.push({...product,quantity:total});
  }
  return next;
}

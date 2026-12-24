const EPSILON = 0.001;

const toQuantity = value => {
  if ((typeof value !== 'number' && typeof value !== 'string') || String(value).trim() === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};

const near = (a, b) => Math.abs(a - b) < EPSILON;
const compareLogs = (a, b) => {
  const time = Date.parse(a.created_at) - Date.parse(b.created_at);
  if (time) return time;
  const left = String(a.id ?? '');
  const right = String(b.id ?? '');
  if (/^\d+$/.test(left) && /^\d+$/.test(right)) {
    return BigInt(left) < BigInt(right) ? -1 : BigInt(left) > BigInt(right) ? 1 : 0;
  }
  return left.localeCompare(right);
};

/** Only reconcile a complete chain following an explicit opening-stock record. */
export function reconcileInventory(products, logs) {
  if (!Array.isArray(products) || !Array.isArray(logs)) throw new Error('Inventory response is incomplete.');
  const byProduct = new Map();
  for (const log of logs) {
    const id = String(log.product_id);
    if (!byProduct.has(id)) byProduct.set(id, []);
    byProduct.get(id).push(log);
  }

  return products.map(product => {
    const currentStock = toQuantity(product.stock);
    const row = {
      id: product.id,
      name: product.name ?? product.itname ?? 'Unnamed product',
      barcode: product.barcode,
      currentStock,
      theoreticalStock: null,
      difference: null,
      status: 'unknown',
      reason: ''
    };
    const unknown = reason => ({...row, reason});
    if (currentStock === null) return unknown('Current system stock is unavailable.');
    const entries = byProduct.get(String(product.id)) ?? [];
    if (!entries.length) return unknown('No movement history found.');
    if (entries.some(log => !Number.isFinite(Date.parse(log.created_at)) || log.id == null)) {
      return unknown('Movement order cannot be established.');
    }
    const ordered = [...entries].sort(compareLogs);
    const openingIndex = ordered.findLastIndex(log => String(log.change_type ?? '').trim().toLowerCase() === 'opening');
    if (openingIndex < 0) return unknown('No opening-stock record; baseline unknown.');
    let expected = toQuantity(ordered[openingIndex].new_stock);
    if (expected === null) return unknown('Opening stock is unavailable.');
    for (const log of ordered.slice(openingIndex + 1)) {
      const oldStock = toQuantity(log.old_stock);
      const newStock = toQuantity(log.new_stock);
      if (oldStock === null || newStock === null || !near(expected, oldStock)) {
        return unknown('Movement history has missing quantities or a gap.');
      }
      // Never infer sign from change_qty: it may already be signed.
      const movement = newStock - oldStock;
      expected += movement;
    }
    const difference = currentStock - expected;
    return {
      ...row,
      theoreticalStock: expected,
      difference,
      status: near(difference, 0) ? 'match' : 'mismatch',
    };
  });
}

export const STOCK_COUNT_LIMIT = 40;
const SALE_WINDOW_DAYS = 30;

/** A read-only queue, not a recommendation to alter stock. */
export function buildStockCountQueue(products, logs, asOf = Date.now()) {
  const cutoff = asOf - SALE_WINDOW_DAYS * 86_400_000;
  const sales = new Map();
  const seen = new Set();
  for (const log of logs) {
    const timestamp = Date.parse(log.created_at);
    const oldStock = toQuantity(log.old_stock);
    const newStock = toQuantity(log.new_stock);
    if (log.id == null || log.product_id == null || seen.has(String(log.id)) ||
        String(log.change_type ?? '').trim().toLowerCase() !== 'sale' ||
        !Number.isFinite(timestamp) || timestamp < cutoff || timestamp > asOf ||
        oldStock === null || newStock === null || newStock >= oldStock) continue;
    seen.add(String(log.id));
    const id = String(log.product_id);
    sales.set(id, (sales.get(id) ?? 0) + 1);
  }
  const rows = products.filter(p => p.is_active === true && p.is_deleted !== true).map(p => ({
    id: p.id,
    name: p.name || p.itname || 'Unnamed product',
    barcode: String(p.barcode ?? '').trim(),
    unit: p.unit_name || p.unitcode || '',
    systemStock: toQuantity(p.stock),
    recordedSales: sales.get(String(p.id)) ?? 0,
  }));
  const byName = (a, b) => a.name.localeCompare(b.name) || String(a.id).localeCompare(String(b.id));
  const negatives = rows.filter(r => r.systemStock !== null && r.systemStock < 0)
    .sort((a, b) => a.systemStock - b.systemStock || byName(a, b));
  const zero = rows.filter(r => r.systemStock === 0)
    .sort((a, b) => b.recordedSales - a.recordedSales || byName(a, b));
  const noBarcode = rows.filter(r => !r.barcode).sort(byName);
  return {
    negatives,
    zero: zero.slice(0, STOCK_COUNT_LIMIT),
    zeroTotal: zero.length,
    zeroWithSales: zero.filter(r => r.recordedSales > 0).length,
    noBarcode,
    asOf,
  };
}

export function stockCountWorkbookRows(queue) {
  const ids = new Set();
  const countRows = [...queue.negatives, ...queue.zero].filter(row => {
    if (ids.has(row.id)) return false;
    ids.add(row.id);
    return true;
  });
  return {
    count: [
      ['Product ID', 'Product', 'Barcode', 'Unit', 'System stock', 'Recorded sale movements (last 30 days)', 'Physical count', 'Counted at', 'Counted by', 'Notes'],
      ...countRows.map(r => [String(r.id), r.name, r.barcode, r.unit, r.systemStock, r.recordedSales]),
    ],
    barcode: [
      ['Product ID', 'Product', 'Unit', 'System stock', 'Loose / no barcode needed?', 'Verified barcode', 'Notes'],
      ...queue.noBarcode.map(r => [String(r.id), r.name, r.unit, r.systemStock]),
    ],
  };
}

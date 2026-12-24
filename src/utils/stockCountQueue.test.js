import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildStockCountQueue, stockCountWorkbookRows, STOCK_COUNT_LIMIT } from './inventoryReconciliation.js';

const asOf = Date.parse('2026-12-24T08:00:00Z');
const product = (id, stock, extra = {}) => ({
  id, stock, name: `Item ${id}`, barcode: '001234', unit_name: 'kg', is_active: true, is_deleted: false, ...extra,
});
const sale = (id, product_id, extra = {}) => ({
  id, product_id, old_stock: 0.5, new_stock: 0.25, change_type: 'sale', created_at: '2026-12-23T02:00:00Z', ...extra,
});

test('filters inactive and deleted rows; negative and absent stock are not zero', () => {
  const result = buildStockCountQueue([
    product(1, 0), product(2, -0.25), product(3, null, { barcode: '   ' }),
    product(4, '', { barcode: null }), product(5, 0, { is_deleted: true }),
    product(6, 0, { is_active: false }), product(7, '0.0'), product(8, -1.5),
    product(9, 2, { is_active: null, barcode: '' }),
  ], [], asOf);
  assert.deepEqual(result.negatives.map(r => r.id), [8, 2]);
  assert.deepEqual(result.zero.map(r => r.id), [1, 7]);
  assert.deepEqual(result.noBarcode.map(r => r.id), [3, 4]);
  assert.deepEqual(result.noBarcode.map(r => r.systemStock), [null, null]);
});

test('uses only recent, distinct, recorded sale reductions and reports total separately', () => {
  const products = Array.from({ length: 55 }, (_, i) => product(i + 1, 0));
  const result = buildStockCountQueue(products, [
    sale(1, 55), sale(2, 55), sale(2, 55), sale(3, 53),
    sale(4, 54, { created_at: '2026-11-23T08:00:00Z' }),
    sale(5, 54, { created_at: '2026-12-25T08:00:00Z' }),
    sale(6, 54, { change_type: 'damage' }), sale(7, 54, { new_stock: 5 }),
    sale(8, 54, { old_stock: '  ' }), sale(9, 54, { created_at: 'invalid' }),
  ], asOf);
  assert.equal(result.zero.length, STOCK_COUNT_LIMIT);
  assert.equal(result.zeroTotal, 55);
  assert.equal(result.zeroWithSales, 2);
  assert.deepEqual(result.zero.slice(0, 2).map(r => [r.id, r.recordedSales]), [[55, 2], [53, 1]]);
});

test('exports exact barcode text and leaves physical counts unentered', async () => {
  const result = buildStockCountQueue([
    product(1, -0.25), product(2, 0, { barcode: '' }), product(3, 1, { barcode: null }),
  ], [], asOf);
  const sheets = stockCountWorkbookRows(result);
  assert.deepEqual(sheets.count.slice(1), [
    ['1', 'Item 1', '001234', 'kg', -0.25, 0], ['2', 'Item 2', '', 'kg', 0, 0],
  ]);
  assert.deepEqual(sheets.barcode.slice(1), [
    ['2', 'Item 2', 'kg', 0], ['3', 'Item 3', 'kg', 1],
  ]);
  const XLSX = await import('xlsx');
  const sheet = XLSX.utils.aoa_to_sheet(sheets.count);
  assert.equal(sheet.C2.t, 's');
  assert.equal(sheet.G2, undefined);
});

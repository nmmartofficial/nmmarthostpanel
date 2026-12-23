import test from 'node:test';
import assert from 'node:assert/strict';
import { purchaseLine, purchaseError, purchaseTotals, scanProducts } from './inventoryPurchase.js';
import { inventoryAlerts } from './reporting.js';

const product = {id: 1, barcode: '001', purcrate: 10.15, gst_percent: 5};
const row = {...purchaseLine(product), quantity: 3};
const form = {supplier_id: '2', invoice_date: '2026-01-01', invoice_number: ' AB '};
const check = (rows, history = []) => purchaseError(form, purchaseTotals(rows, 0), [{id: 2}], [product], history, '2026-01-01');

test('tax is rounded once per line and payment updates the balance', () => {
  const totals = purchaseTotals([row], '10.01');
  assert.equal(totals.subtotal, 30.45);
  assert.equal(totals.items[0].gst_amount, 1.52);
  assert.equal(totals.total, 31.97);
  assert.equal(totals.balance, 21.96);
  assert.equal(purchaseTotals([row], 31.97).balance, 0);
  assert.equal(purchaseTotals([{...row, quantity: '.5', gst_percent: 0}], 0).total, 5.08);
});

test('reject invalid lines and overpayment', () => {
  for (const patch of [{quantity: 0}, {quantity: -1}, {rate: ''}, {gst_percent: 101}, {rate: -1}]) {
    assert.ok(check([{...row, ...patch}]));
  }
  for (const paid of ['', -1, 32, 1.001]) assert.ok(purchaseTotals([row], paid).error);
});

test('supplier invoice and product uniqueness', () => {
  assert.ok(check([row, {...row, product_id: '1'}]));
  assert.ok(check([{...row, product_id: 3}]));
  assert.ok(check([row], [{supplier_id: 2, invoice_number: 'ab', invoice_date: '2025-04-01'}]));
  assert.equal(check([row], [{supplier_id: 3, invoice_number: 'ab', invoice_date: '2025-04-01'}]), '');
});

test('exact codes preserve zeros and surface ambiguity', () => {
  const products = [product, {barcode: 1}, {barcode: '001', is_active: false}];
  assert.deepEqual(scanProducts(products, ' 001 '), [product]);
  assert.equal(scanProducts([...products, {barcode: '1'}], '1').length, 2);
  assert.deepEqual(scanProducts(products, ''), []);
});

test('stock and expiry filters overlap without classifying zero as low', () => {
  const alerts = p => inventoryAlerts(p, '2026-01-01');
  assert.deepEqual(alerts({stock: 0, opstock: 5, expiry_date: '2026-01-01'}), ['expired','outOfStock']);
  assert.deepEqual(alerts({stock: 2, min_qty: 2, expiry_date: '2026-01-08'}), ['expiring','lowStock']);
  assert.deepEqual(alerts({stock: 2, low_stock_threshold: 0, min_qty: 3}), []);
  assert.deepEqual(alerts({stock: ''}), ['unknown']);
  assert.deepEqual(alerts({stock: 0, is_active: false}), []);
});

test('different named batches are allowed and expiry is validated', () => {
  const b1 = {...row, batch_number: 'A-1', expiry_date: '2026-02-01'};
  const b2 = {...row, batch_number: 'B-2', expiry_date: '2026-03-01'};
  assert.equal(check([b1,b2]), '');
  assert.match(check([b1,{...b2,batch_number:' a-1 '}]), /Same item and batch/);
  assert.match(check([{...row,expiry_date:'2026-01-01'}]), /Expiry/);
  assert.match(check([{...row,expiry_date:'2026-02-30'}]), /Expiry/);
  assert.equal(check([row],[{supplier_id:2, invoice_number:'ab', invoice_date:'2025-03-31'}]), '');
  assert.equal(check([row],[{supplier_id:2, invoice_number:'ab', invoice_date:'2025-04-01',is_deleted:true}]), '');
});
test('stock unit accepts three decimals and rejects silent rounding of prices and quantities', () => {
  assert.equal(check([{...row, quantity:1.125}]), '');
  assert.ok(check([{...row, quantity:1.1125}]));
  assert.ok(check([{...row, rate:10.015}]));
  assert.ok(check([{...row, gst_percent:5.005}]));
});

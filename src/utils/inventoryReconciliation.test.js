import test from 'node:test';
import assert from 'node:assert/strict';
import { reconcileInventory } from './inventoryReconciliation.js';

const product = { id: 7, name: 'Rice', stock: '8' };
const log = (id, change_type, old_stock, new_stock, change_qty, hour) => ({
  id, product_id: '7', change_type, old_stock, new_stock, change_qty,
  created_at: `2026-12-20T${String(hour).padStart(2, '0')}:00:00Z`
});
const opening = log(1, 'opening', null, 10, 10, 1);
const sale = log(2,'sale',10,6,-4,2);
const purchase = log(3,'purchase','6','8',2,3);

test('signed decreases and increases follow old/new quantities, never change_qty sign', () => {
  const [result] = reconcileInventory([product], [purchase, sale, opening]);
  assert.equal(result.status,'match');
  assert.equal(result.theoreticalStock,8);
  assert.equal(result.difference,0);
  const [legacy] = reconcileInventory([{...product,stock:6}], [opening,{...sale,change_qty:4}]);
  assert.equal(legacy.status,'match');
});

test('complete history with actual system discrepancy reports signed difference', () => {
  const [result] = reconcileInventory([{...product,stock:5}], [opening,sale,purchase]);
  assert.equal(result.status,'mismatch');
  assert.equal(result.difference,-3);
});

test('missing opening baseline or history is unknown, not zero or verified', () => {
  for (const entries of [[],[sale,purchase]]) {
    const [result] = reconcileInventory([{...product,stock:0}],entries);
    assert.equal(result.status,'unknown');
    assert.equal(result.theoreticalStock,null);
    assert.equal(result.difference,null);
    assert.ok(result.reason);
  }
});

test('missing quantities, invalid time or discontinuous history are unknown', () => {
  for (const entries of [
    [opening,{...sale,new_stock:null}],
    [opening,{...sale,old_stock:''}],
    [opening,{...sale,old_stock:12}],
    [opening,{...sale,created_at:null}]
  ]) {
    const [result] = reconcileInventory([product],entries);
    assert.equal(result.status,'unknown');
  }
});

test('a new explicit opening stock establishes a new baseline', () => {
  const [result] = reconcileInventory([product], [opening,sale,log(4,'opening',null,12,12,4),log(5,'sale',12,8,-4,5)]);
  assert.equal(result.status,'match');
  assert.equal(result.theoreticalStock,8);
});

test('no malformed current stock is treated as zero; unrelated product rows excluded', () => {
  const [result] = reconcileInventory([{...product,stock:null}],[opening]);
  assert.equal(result.status,'unknown');
  assert.equal(result.currentStock,null);
  const [other] = reconcileInventory([product], [{...opening,product_id:99}]);
  assert.equal(other.status,'unknown');
});

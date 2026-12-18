import test from 'node:test';
import assert from 'node:assert/strict';
import { canArchive, statusOptions, isOnline } from './orderProtection.js';
const item = { customer_id:'buyer', order_type:'pos_counter', idempotency_payload_hash:'hash', order_status:'confirmed' };
test('customer checkout overrides legacy POS label', () => {
  assert.ok(isOnline(item));
  assert.ok(!isOnline({order_type:'pos_counter'}));
});
test('only closed orders archive, with no reversal in online status menu', () => {
  assert.ok(!canArchive(item));
  for(const order_status of ['cancelled','returned','delivered']) {
    const order = {...item,order_status};
    assert.ok(canArchive(order));
    assert.deepEqual(statusOptions(order),[order_status]);
  }
});
test('cancellation choices stay within the backend rules', () => {
  assert.ok(statusOptions(item).includes('cancelled'));
  assert.ok(!statusOptions(item).includes('pending'));
  for (const patch of [{payment_status:'paid'},{razorpay_order_id:'x'},{order_status:'out_for_delivery'},{idempotency_payload_hash:null}]) {
    assert.ok(!statusOptions({...item,...patch}).includes('cancelled'));
  }
});

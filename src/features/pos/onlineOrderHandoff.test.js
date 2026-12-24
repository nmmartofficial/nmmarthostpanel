import test from 'node:test';
import assert from 'node:assert/strict';
import { counterOrderHandoffHref, readCounterOrderPointer, findCounterOrderHandoff } from './onlineOrderQueue.js';

const user = { tenant_id: 1, company_code: 'NMM001' };
const order = { id: '9007199254740993', tenant_id: 1, company_code: 'NMM001',
  customer_id: 'fixture', idempotency_payload_hash: 'order', order_type: 'pos_counter', order_status: 'packed' };

test('POS passes just an exact order ID to the correct company Orders tab', () => {
  const link = counterOrderHandoffHref('/nm-mart/orders', order.id);
  assert.equal(link, '/nm-mart/orders?counterOrder=9007199254740993');
  assert.equal(readCounterOrderPointer(new URL(link, 'https://example.test').search), order.id);
  assert.equal(counterOrderHandoffHref('/orders', 123), '/orders?counterOrder=123');
  assert.equal(counterOrderHandoffHref('/orders', Number(order.id)), null);
  for (const unsafe of ['//example.test/orders','/orders#','/orders?hide','/retail/branch/orders']) {
    assert.equal(counterOrderHandoffHref(unsafe, 123), null);
  }
  for (const invalid of ['?counterOrder=1&counterOrder=2','?counterOrder=01','?counterOrder=1e4','?counterOrder=-1','?counterOrder=12345678901234567890']) {
    assert.equal(readCounterOrderPointer(invalid), null);
  }
});

test('handoff opens only a matching original online order in the active store', () => {
  const unrelated = { ...order, id: '9' };
  assert.equal(findCounterOrderHandoff([unrelated,order],user,order.id),order);
  for (const variant of [
    { tenant_id: 2 }, { company_code: 'OTHER' }, { is_deleted: true }, { admin_archived_at: 'closed' },
    { cashier_shift_id: 2 }, { customer_id: null }, { order_status: 'delivered' }, { order_status: 'returned' }
  ]) assert.equal(findCounterOrderHandoff([{ ...order, ...variant }],user,order.id),null);
  assert.equal(findCounterOrderHandoff([order],{},order.id),null);
  const unsafeNumber = Number(order.id);
  assert.equal(findCounterOrderHandoff([{ ...order, id: unsafeNumber }], user, String(unsafeNumber)), null);
});

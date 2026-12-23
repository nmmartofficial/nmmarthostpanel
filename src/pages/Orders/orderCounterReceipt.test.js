import test from 'node:test';
import assert from 'node:assert/strict';
import { isSavedCounterReceipt, readOrderCounterReceipt } from './orderCounterReceipt.js';

const scope = { tenant_id: 1, company_code: 'NMM001' };
const order = { ...scope, id: 42, cashier_admin_user_id: 7, order_number: 'NM2627-000002',
  order_type: 'pos_counter', payment_status: 'paid', items: null };
const row = { id: '42', order_number: order.order_number, created_at: '2026-12-23T15:03:00Z',
  subtotal: 52, total_amount: 52, total_gst: 1.43, items: [
    { id: 1, product_name: 'Saved product one', quantity: 1, rate: 30, total: 30, gst_percent: 5, gst_amount: 1 },
    { id: 2, product_name: 'Saved product two', quantity: 2, rate: 11, total: 22, gst_percent: 5, gst_amount: .43 },
  ] };
test('Orders prints two persisted counter lines even when the list row contains no inline items', async () => {
  const invoice = await readOrderCounterReceipt({rpc: async (name, args) => {
    assert.equal(name, 'pos_saved_bill_invoice');
    assert.deepEqual(args, {p_tenant_id: 1, p_company_code: 'NMM001', p_order_id: 42});
    return {data: row};
  }}, scope, order);
  assert.deepEqual(invoice.items.map(item => [item.name, item.quantity, item.rate, item.total]),
    [['Saved product one', 1, 30, 30], ['Saved product two', 2, 11, 22]]);
});
test('missing item rows, backend errors and mismatched bills cannot be printed', async () => {
  await assert.rejects(readOrderCounterReceipt({rpc:async()=>({data:{...row, items: []}})}, scope, order), /items are unavailable/);
  await assert.rejects(readOrderCounterReceipt({rpc:async()=>({data:{...row, order_number:'OTHER'}})}, scope, order), /did not match/);
  await assert.rejects(readOrderCounterReceipt({rpc:async()=>({error:new Error('Not authorized')})}, scope, order), /Not authorized/);
});
test('cross-store orders stop before backend and online orders keep their existing flow', async () => {
  await assert.rejects(readOrderCounterReceipt({rpc:()=>assert.fail('unexpected lookup')}, {...scope, tenant_id:2}, order), /active store/);
  assert.equal(isSavedCounterReceipt({...order, customer_id:123, shipping_address:'delivery'}), false);
  assert.equal(isSavedCounterReceipt({...order, payment_status:'pending'}), false);
});

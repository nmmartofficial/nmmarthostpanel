import test from 'node:test';
import assert from 'node:assert/strict';
import { paymentRows } from './paymentRows.js';

const order = { total_amount: '100.50', wallet_applied: 30, amount_due: '70.50', payment_status: 'pending' };
test('pending COD excludes wallet and never claims payment', () => {
  assert.deepEqual(paymentRows(order).slice(1), [['Wallet applied', '₹30.00'], ['After wallet (pending)', '₹70.50']]);
});
test('cancelled and refunded orders give no payment instruction', () => {
  for (const state of ['cancelled', 'refunded']) {
    assert.equal(paymentRows({ ...order, order_status: state }).at(-1)[0], 'Order status');
  }
});
test('paid includes wallet exactly once', () => {
  assert.deepEqual(paymentRows({ ...order, payment_status: 'paid' }).at(-1), ['Amount paid incl. wallet', '₹100.50']);
});
test('incomplete and inconsistent amounts require review', () => {
  for (const patch of [{amount_due:null},{wallet_applied:''},{total:99},{amount_due:100},{amount_due:-1}]) {
    assert.equal(paymentRows({...order,...patch}).at(-1)[1], 'Verify payment details');
  }
});

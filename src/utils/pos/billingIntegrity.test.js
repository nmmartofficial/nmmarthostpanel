import assert from 'node:assert/strict';
import test from 'node:test';
import { calcBillTotals, calcReverseGST, getCartUnitPrice, summarizePOSPaymentAmounts } from './calculations.js';
import { buildAtomicCheckoutPayload, getCheckoutKey, runPOSCheckoutOnce } from './atomicCheckout.js';

const product = (id, price = 10, gst = 5) => ({ id, sale_rate: price, quantity: 1, gst_percent: gst });
const bill = (cart, options = {}) => calcBillTotals({ cart, gstPricingMode: 'inclusive', ...options });

test('allocate paise to the final non-free item and balance GST lines', () => {
  const cart = [product(1), product(2), product(3), product(4)];
  const promotion = { discountAmount: 10, itemDiscounts: { 4: 10 } };
  const totals = bill(cart, { flatDiscount: 1, promotion });
  assert.equal(totals.taxError, '');
  assert.equal(totals.billingError, '');
  assert.equal(totals.finalTotal, 29);
  const lines = Object.values(totals.taxBreakdown.items);
  assert.deepEqual(lines.map(x => x.discountAmount), [0.33, 0.33, 0.34, 10]);
  assert.deepEqual(lines.map(x => x.total), [9.67, 9.67, 9.66, 0]);
  for (const line of lines) assert.equal(Math.round((line.gstAmount + line.taxableAmount) * 100), Math.round(line.total * 100));
  const onePaisa = bill(cart, { promotion, flatDiscount: 0.01 });
  assert.equal(onePaisa.taxBreakdown.items[3].discountAmount, 0.01);
  assert.equal(onePaisa.taxBreakdown.items[4].total, 0);
});

test('half-up GST and round-off follow decimal rules', () => {
  assert.deepEqual(calcReverseGST(0.13, 4), { taxableAmount: 0.12, gstAmount: 0.01 });
  const totals = bill([product(1, 10.7)], { flatDiscount: 0.2 });
  assert.equal(totals.finalTotal, 11);
  assert.equal(totals.roundOff, 0.5);
  assert.equal(getCartUnitPrice({ onlinerate: '0.00', sale_rate: 30 }), 30);
  assert.equal(getCartUnitPrice({ sale_rate: -2 }), null);
});

test('invalid discounts, duplicate lines and invalid GST block checkout', () => {
  const cart = [product(1)];
  for (const inputs of [{ flatDiscount: -1 }, { billDiscount: 10, flatDiscount: 1 },
    { deliveryChargePercent: -5 }, { flatDiscount: 10.01 }, { billDiscount: '2abc' },
    { promotion: { discountAmount: 1, itemDiscounts: { 2: 1 } } },
    { promotion: { discountAmount: 1, itemDiscounts: { 1: 2 } } }]) {
    assert.ok(bill(cart, inputs).billingError);
  }
  assert.equal(bill([product(1), product('1')]).taxError, 'INVALID_POS_CART_LINE');
  assert.ok(bill([product(2, 5, -1)]).taxError);
  assert.throws(() => buildAtomicCheckoutPayload({ cart: [product(1), product('1')], totalAmount: 20, paidAmount: 20 }), /DUPLICATE_PRODUCT/);
});

test('mixed payments use exact paise and cannot turn digital overpayment into cash change', () => {
  const summary = summarizePOSPaymentAmounts({ Cash: '11', Card: '30.01', UPI: '59.99' }, 100);
  assert.equal(summary.isValid, true);
  assert.equal(summary.changeReturn, 1);
  assert.equal(summary.paymentMethod, 'mixed');
  assert.equal(summarizePOSPaymentAmounts({ Card: '40.01', UPI: '60' }, 100).error, 'NON_CASH_PAYMENT_EXCEEDS_TOTAL');
  for (const value of ['1e2', '0x64', '99.999', true, [], Infinity, -1]) {
    assert.equal(summarizePOSPaymentAmounts({ Cash: value }, 100).error, 'INVALID_PAYMENT_AMOUNT');
  }
});

test('a retry uses the same transaction key and a confirmed sale stays locked on receipt failure', async () => {
  const key = { current: null };
  const lock = { current: false };
  const first = getCheckoutKey(key);
  await assert.rejects(runPOSCheckoutOnce(lock, async () => { throw new Error('offline'); }), /offline/);
  assert.equal(lock.current, false);
  await assert.rejects(runPOSCheckoutOnce(lock, async confirm => {
    assert.equal(getCheckoutKey(key), first);
    confirm();
    throw new Error('receipt unavailable');
  }), /receipt unavailable/);
  assert.equal(lock.current, true);
  assert.equal(await runPOSCheckoutOnce(lock, async () => assert.fail('duplicate sale')), false);
  key.current = null;
  assert.notEqual(getCheckoutKey(key), first);
});

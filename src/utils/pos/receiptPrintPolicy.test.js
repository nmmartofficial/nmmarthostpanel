import test from 'node:test';
import assert from 'node:assert/strict';
import { canUseRetsolDirect, matchesSavedPrintReceipt } from './receiptPrintPolicy.js';

test('RETSOL direct printing is limited to the NM Mart store, and can be disabled', () => {
  const nmMart = { tenant_id: 1, company_code: 'NMM001' };
  assert.equal(canUseRetsolDirect(nmMart, 'true'), true);
  assert.equal(canUseRetsolDirect(nmMart, 'false'), false);
  assert.equal(canUseRetsolDirect({ ...nmMart, company_code: 'OTHER' }, 'true'), false);
  assert.equal(canUseRetsolDirect({ ...nmMart, tenant_id: 2 }, 'true'), false);
  assert.equal(canUseRetsolDirect(null, 'true'), false);
});

test('receipt print controls require the complete paid saved bill matching the selection', () => {
  const receipt = { id: '42', order_number: 'NM-42', payment_status: 'paid', items: [{ id: 'a' }] };
  assert.equal(matchesSavedPrintReceipt(receipt, 42, 'NM-42'), true);
  assert.equal(matchesSavedPrintReceipt(receipt, 43), false);
  assert.equal(matchesSavedPrintReceipt(receipt, 42, 'NM-43'), false);
  assert.equal(matchesSavedPrintReceipt(receipt, null), false);
  assert.equal(matchesSavedPrintReceipt({ ...receipt, payment_status: 'unpaid' }, 42), false);
  assert.equal(matchesSavedPrintReceipt({ ...receipt, items: [] }, 42), false);
});

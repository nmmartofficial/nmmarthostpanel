import test from 'node:test';
import assert from 'node:assert/strict';
import { receiptNumber, receiptTimestamp, savedDiscountPercent, thermalTenderRows } from './thermalReceiptValues.js';

test('historical unknown values are not formatted as zero', () => {
  assert.equal(receiptNumber(null), null);
  assert.equal(receiptNumber(''), null);
  assert.equal(receiptNumber('0'), 0);
  assert.deepEqual(thermalTenderRows({payment_method:'cash',total_amount:100}), []);
  assert.equal(savedDiscountPercent({quantity:1,rate:200}), null);
});
test('line discount, recorded tender/change, and IST bill date only use saved inputs', () => {
  assert.equal(savedDiscountPercent({quantity:2,rate:100,discount_amount:20, discount_percent:0}),10);
  assert.deepEqual(thermalTenderRows({receipt:{tenders:{cash:90,upi:40,card:0,cash_tendered:100,cash_change:10}}}),
    [['Cash',90],['UPI',40],['Cash tendered',100],['Change',10]]);
  assert.deepEqual(receiptTimestamp('2026-12-22T19:15:00Z'),{date:'23/12/2026',time:'00:45'});
});

test('reprints the persisted return credit separately from cash',()=>{
  assert.deepEqual(thermalTenderRows({tenders:{cash:65,return_credit:35}}),[['Cash',65],['Return store credit',35]]);
});

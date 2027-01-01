import test from 'node:test';
import assert from 'node:assert/strict';
import {summarizePOSPaymentAmounts} from './calculations.js';
import {buildAtomicCheckoutPayload} from './atomicCheckout.js';
import {thermalTenderRows} from './thermalReceiptValues.js';

test('customer credit is a receivable and never a collected tender',()=>{
  const summary=summarizePOSPaymentAmounts({Cash:0,Credit:100},100);
  assert.equal(summary.isValid,true);
  assert.equal(summary.paymentMethod,'credit');
  const payload=buildAtomicCheckoutPayload({cart:[{id:10,quantity:1,sale_rate:100}],
    selectedUser:{id:50,name:'Customer'},subtotal:100,totalAmount:100,discount:0,deliveryCharge:0,
    paymentMethod:'credit',paidAmount:summary.paidTotal,paymentAmounts:{Cash:0,Credit:100}});
  assert.equal(payload.order_header.payment_status,'credit');
  assert.equal(payload.payment.amount,0);
  assert.equal(payload.payment.received,0);
  assert.deepEqual(payload.payment.tenders,{});
  assert.deepEqual(thermalTenderRows({payment_method:'credit',payment_status:'credit',total_amount:100}),[['Customer udhaar',100]]);
});

test('credit requires a customer and cannot mix with collected payments',()=>{
  assert.equal(summarizePOSPaymentAmounts({Cash:20,Credit:80},100).isValid,false);
  assert.equal(summarizePOSPaymentAmounts({Credit:90},100).isValid,false);
  assert.throws(()=>buildAtomicCheckoutPayload({cart:[{id:10,quantity:1,sale_rate:100}],
    totalAmount:100,paymentMethod:'credit',paidAmount:100,paymentAmounts:{Credit:100}}),/Select a customer/);
});

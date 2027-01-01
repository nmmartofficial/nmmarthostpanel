import test from 'node:test';
import assert from 'node:assert/strict';
import {summarizePOSPaymentAmounts} from './calculations.js';
import {buildAtomicCheckoutPayload} from './atomicCheckout.js';
import {thermalTenderRows} from './thermalReceiptValues.js';

test('wallet checkout is customer-bound and cannot mix with other tenders',()=>{
  assert.equal(summarizePOSPaymentAmounts({Wallet:100},100).paymentMethod,'wallet');
  assert.equal(summarizePOSPaymentAmounts({Wallet:60,Cash:40},100).isValid,false);
  const args={cart:[{id:10,quantity:1,sale_rate:100}],totalAmount:100,paidAmount:100,
    paymentMethod:'wallet',paymentAmounts:{Wallet:100}};
  assert.throws(()=>buildAtomicCheckoutPayload(args),/customer/);
  assert.deepEqual(buildAtomicCheckoutPayload({...args,selectedUser:{id:50}}).payment.tenders,
    {cash:0,upi:0,card:0,wallet:100});
  assert.deepEqual(thermalTenderRows({tenders:{wallet:100}}),[['Customer wallet',100]]);
});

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
  assert.deepEqual(thermalTenderRows({payment_method:'credit',payment_status:'credit',total_amount:100,tenders:{cash:0,upi:0,card:0}}),[['Customer udhaar',100]]);
});

test('credit requires a customer and reconciles partial collections',()=>{
  const summary=summarizePOSPaymentAmounts({Cash:20,UPI:30,Credit:50},100);
  assert.equal(summary.isValid,true);
  assert.equal(summary.paymentMethod,'credit');
  const payload=buildAtomicCheckoutPayload({cart:[{id:10,quantity:1,sale_rate:100}],
    selectedUser:{id:50},totalAmount:100,paymentMethod:'credit',paidAmount:100,paymentReferences:{upi:'UPI-12345'},paymentAmounts:{Cash:20,UPI:30,Credit:50}});
  assert.equal(payload.payment.amount,50);
  assert.equal(payload.payment.settlement_method,'mixed');
  assert.deepEqual(payload.payment.tenders,{cash:20,upi:30,card:0});
  assert.deepEqual(thermalTenderRows({...payload.order_header,tenders:payload.payment.tenders}),
    [['Cash',20],['UPI',30],['Customer udhaar',50]]);
  assert.equal(summarizePOSPaymentAmounts({Cash:20,Credit:90},100).isValid,false);
  assert.equal(summarizePOSPaymentAmounts({Credit:90},100).isValid,false);
  assert.throws(()=>buildAtomicCheckoutPayload({cart:[{id:10,quantity:1,sale_rate:100}],
    totalAmount:100,paymentMethod:'credit',paidAmount:100,paymentAmounts:{Credit:100}}),/Select a customer/);
});

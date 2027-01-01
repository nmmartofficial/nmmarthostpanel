import assert from 'node:assert/strict';
import test from 'node:test';
import { availableUnits, scannedProduct, reviewCart } from './selfCheckout.js';
import { reserveRequest } from './retryJournal.js';
import { buildAtomicCheckoutPayload } from './atomicCheckout.js';

const item = {id:1, name:'Coffee', barcode:'0012', stock:1, opstock:12, sale_rate:150, gst_percent:5};
const config = [{key:'pos_gst_pricing_mode',value:'inclusive'}];
const review = (patch,qty=1) => reviewCart([{id:1,quantity:qty}],[{...item,...patch}],config);

test('inclusive self checkout keeps zero GST, rejects stale stock and missing GST', () => {
  assert.equal(review({}).bill.finalTotal,150);
  assert.equal(review({}).bill.totalGst,7.14);
  assert.equal(review({gst_percent:0}).bill.totalGst,0);
  assert.ok(review({gst_percent:null}).error);
  assert.ok(review({stock:0}).error);
  assert.ok(review({},2).error);
  assert.ok(review({is_active:false}).error);
  assert.equal(availableUnits({stock:'',opstock:12}),0);
});

test('exact scan ignores HSN, detects duplicates and handles numeric codes',()=>{
  const numeric = {...item,barcode:12,hsn_code:'0012'};
  assert.equal(scannedProduct([item,numeric],' 0012 '),item);
  assert.equal(scannedProduct([numeric],'12'),numeric);
  assert.throws(()=>scannedProduct([item,item],'0012'),/Multiple/);
  assert.throws(()=>scannedProduct([numeric],'0012'),/not found/);
  assert.throws(()=>scannedProduct([{...item,stock:0}],'0012'),/stock/);
});

test('retry survives a new component, is scope bound and contains no customer text',async()=>{
  const store = new Map();
  const storage = {getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)};
  const cashier={id:7,tenant_id:3,company_code:'A'};
  const request=(patch={},n=1)=>reserveRequest({...cashier,...patch},'sale',{name:'private name',n},crypto.randomUUID(),storage);
  const first=await request();
  assert.equal((await request()).key,first.key);
  assert.equal((await request({},2)).changed,true);
  assert.notEqual((await request({company_code:'B'})).key,first.key);
  assert.notEqual((await request({id:8})).key,first.key);
  assert.ok(!JSON.stringify([...store]).includes('private name'));
  first.finish();
  assert.notEqual((await request()).key,first.key);
});

test('settled tender excludes change, including mixed cash and digital',()=>{
  const {payment} = buildAtomicCheckoutPayload({cart:[{...item,quantity:1}],subtotal:150,totalAmount:150,
    paidAmount:170,paymentMethod:'mixed',paymentReferences:{upi:'UPI-12345',card:'CARD-12345'},paymentAmounts:{Cash:120,UPI:30,Card:20}});
  assert.deepEqual(payment.tenders,{cash:100,upi:30,card:20});
  assert.equal(payment.amount,150);
  assert.equal(payment.change,20);
});

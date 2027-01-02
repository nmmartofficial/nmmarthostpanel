import assert from 'node:assert/strict';
import test from 'node:test';
import {isRetailOfferTime,quoteBuyXGetY,quoteHappyHours,quoteSchemeAmount} from './retailPromotionRules.js';
const scope={tenantId:1,companyCode:'NMM001'};
const scoped={tenant_id:1,company_code:'NMM001',is_active:true};
const catalog=[
  {...scoped,id:12,sale_rate:'55.75',stock:12},
  {...scoped,id:13,sale_rate:'20.10',stock:4},
  {...scoped,tenant_id:2,company_code:'OTHER',id:14,sale_rate:'1.20',stock:40}
];
test('Happy Hours uses IST, includes start, excludes end, and supports overnight windows',()=>{
  assert.equal(isRetailOfferTime('18:00','20:00','2027-01-02T12:30:00Z'),true);
  assert.equal(isRetailOfferTime('18:00','20:00','2027-01-02T14:30:00Z'),false);
  assert.equal(isRetailOfferTime('22:00','02:00','2027-01-02T19:00:00Z'),true);
  assert.equal(isRetailOfferTime('22:00','02:00','2027-01-02T20:30:00Z'),false);
  assert.equal(isRetailOfferTime('12:00','12:00','2027-01-02T06:30:00Z'),false);
});
test('Happy Hours reads the real scoped rate and rejects non-discounts and foreign items',()=>{
  const rule={...scoped,startTime:'18:00',endTime:'20:00',productId:12,offerRate:'40.30'};
  const input={catalog,scope,instant:'2027-01-02T12:30:00Z'};
  assert.deepEqual(quoteHappyHours({...input,rule}),{status:'eligible',productId:'12',regularPaise:5575,offerPaise:4030,savingPaise:1545});
  assert.deepEqual(quoteHappyHours({...input,rule:{...rule,offerRate:70}}),{status:'invalid'});
  assert.deepEqual(quoteHappyHours({...input,rule:{...rule,productId:14}}),{status:'invalid'});
});
test('Buy X Get Y quotes only a separate gift already in the cart and in available stock',()=>{
  const rule={...scoped,buyId:12,giftId:13,buyQty:2,giftQty:1};
  assert.deepEqual(quoteBuyXGetY({rule,catalog,scope,cart:[{productId:12,qty:4},{productId:13,qty:3}]}),
    {status:'eligible',buyId:'12',giftId:'13',freeQty:2,discountPaise:4020});
  assert.deepEqual(quoteBuyXGetY({rule,catalog,scope,cart:[{productId:12,qty:4}]}),{status:'needs_gift_item'});
  assert.deepEqual(quoteBuyXGetY({rule,catalog,scope,cart:[{productId:12,qty:4},{productId:13,qty:5}]}),{status:'not_in_stock'});
  assert.deepEqual(quoteBuyXGetY({rule:{...rule,giftId:14},catalog,scope,cart:[{productId:12,qty:4},{productId:14,qty:2}]}),{status:'invalid'});
});
test('same-item qualification counts paid and gift units separately',()=>{
  const rule={...scoped,buyId:12,giftId:12,buyQty:2,giftQty:1};
  assert.deepEqual(quoteBuyXGetY({rule,catalog,scope,cart:[{productId:12,qty:2}]}),{status:'not_qualified'});
  assert.deepEqual(quoteBuyXGetY({rule,catalog,scope,cart:[{productId:12,qty:3}]}),
    {status:'eligible',buyId:'12',giftId:'12',freeQty:1,discountPaise:5575});
});
test('Scheme refuses to guess how Amount works or price an unconfirmed basket',()=>{
  const rule={...scoped,amount:999};
  assert.deepEqual(quoteSchemeAmount({rule,scope,regularSubtotal:1200}),{status:'amount_rule_unconfirmed'});
  assert.deepEqual(quoteSchemeAmount({rule:{...rule,amountRule:'minimum_purchase'},scope,regularSubtotal:1200}),{status:'eligible',minimumPaise:99900});
  assert.deepEqual(quoteSchemeAmount({rule:{...rule,amountRule:'bundle_price'},scope,regularSubtotal:1200}),{status:'bundle_items_unconfirmed'});
});

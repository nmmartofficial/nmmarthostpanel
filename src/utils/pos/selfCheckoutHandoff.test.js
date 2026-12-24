import assert from 'node:assert/strict';
import test from 'node:test';
import {
  counterScope, snapshotSelfCheckout, scopedCounterDraft, inspectSelfCheckout, switchSelfCheckout,
  holdPricingDetails, readHeldPricingDetails
} from './selfCheckoutHandoff.js';

const cashier={id:77,tenant_id:2,company_code:'STORE-2'};
const incoming=[{id:10,quantity:2,name:'kiosk snapshot',mrp:1}];
const current=[{id:90,quantity:1}];
const stock=[{id:10,quantity:999,name:'current name',stock:3,mrp:60,sale_rate:50,is_active:true,gst_percent:0}];
const config=[{key:'pos_gst_pricing_mode',value:'inclusive'}];

test('cashier draft and self-checkout proposal are separate and scoped',()=>{
  const draft={cart:current,customer:{user:{id:14}},returnCredit:{code:'local draft'},paymentAmounts:{Cash:50}};
  const scoped={scope:counterScope(cashier),draft};
  const request=snapshotSelfCheckout(incoming,cashier);
  assert.deepEqual(request?.lines,[{id:10,quantity:2}]);
  assert.equal(scopedCounterDraft(scoped,cashier),draft);
  assert.equal(scopedCounterDraft(scoped,{...cashier,id:10}),undefined);
  assert.equal(scopedCounterDraft(scoped,{...cashier,tenant_id:9}),undefined);
  assert.equal(scopedCounterDraft(scoped,{...cashier,company_code:'DIFFERENT'}),undefined);
  assert.equal(snapshotSelfCheckout([incoming[0],incoming[0]],cashier),null);
  assert.equal(snapshotSelfCheckout([{id:10,quantity:.25}],cashier),null);
  assert.equal(snapshotSelfCheckout(incoming,{id:77}),null);
});

test('handoff revalidates catalog, inventory, permissions and availability',()=>{
  const request=snapshotSelfCheckout(incoming,cashier);
  const good=inspectSelfCheckout(request,cashier,stock,config);
  assert.equal(good.error,'');
  assert.equal(good.cart[0].quantity,2);
  assert.equal(good.cart[0].name,'current name');
  assert.equal(good.cart[0].mrp,60);
  assert.ok(inspectSelfCheckout(request,cashier,[{...stock[0],is_deleted:true}],config).error);
  assert.ok(inspectSelfCheckout(request,cashier,[{...stock[0],stock:1}],config).error);
  assert.ok(inspectSelfCheckout(request,{...cashier,id:99},stock,config).error);
  assert.ok(inspectSelfCheckout(request,cashier,stock,config,'loading').error);
});

test('handoff keeps active bill unless explicitly replaced or held successfully',async()=>{
  for(const [choice,active,unresolved,held,outcome] of [
    ['keep',true,false,false,false],
    ['load',true,false,false,false],
    ['hold',true,true,true,false],
    ['hold',true,false,false,false],
    ['hold',true,false,true,true],
    ['replace',true,false,false,true],
    ['load',false,false,false,true]
  ]) {
    let cart=active?current:[];
    let holdCalls=0;
    let replacements=0;
    const result=await switchSelfCheckout(choice,{
      hasCurrent:active,canChange:()=>!unresolved,
      readIncoming:()=>({cart:incoming}),
      holdCurrent:async()=>{holdCalls+=1;return held;},
      replace:rows=>{cart=rows;replacements+=1;}
    });
    assert.equal(Boolean(result.loaded),outcome);
    assert.equal(replacements,outcome?1:0);
    assert.equal(holdCalls,choice==='hold'&&active&&!unresolved?1:0);
    assert.deepEqual(cart,outcome?incoming:active?current:[]);
  }
});

test('hold completion never bypasses later checkout recovery or catalog validation',async()=>{
  let stillSafe=true;
  let testInventory=false;
  const deps={
    hasCurrent:true,canChange:()=>stillSafe,
    readIncoming:()=>testInventory?{error:'Out of stock'}:{cart:incoming},
    holdCurrent:async()=>{stillSafe=false;return true;},
    replace:()=>assert.fail('must not replace')
  };
  assert.equal((await switchSelfCheckout('hold',deps)).held,true);
  stillSafe=true;
  assert.deepEqual(await switchSelfCheckout('hold',{...deps,holdCurrent:async()=>{testInventory=true;return true;}}),
    {held:true,error:'Out of stock'});
});

test('held pricing metadata excludes payment, credit, authorization and stale loyalty balances',()=>{
  const saved=holdPricingDetails({selectedUser:{id:14,loyalty:99},billDiscount:5,flatDiscount:0,couponCode:'PROMO',
    deliveryChargePercent:2,returnCredit:{code:'never persist'},paymentAmounts:{Cash:100},discountOverrideApprovalId:'X'});
  assert.deepEqual(saved,{customerId:14,billDiscount:5,flatDiscount:0,couponCode:'PROMO',deliveryChargePercent:2});
  assert.deepEqual(readHeldPricingDetails({name:'Customer',counterPricingV1:saved}),saved);
  assert.equal(readHeldPricingDetails({name:'Old held bill'}),null);
});

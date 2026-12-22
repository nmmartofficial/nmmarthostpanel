import test from 'node:test';
import assert from 'node:assert/strict';
import {reserveCheckoutAttempt,getPendingCheckout,reconcileCheckout,clearConfirmedCheckout} from './checkoutRecovery.js';
const store=()=>{const m=new Map();return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)}};
const user={tenant_id:1,company_code:'A',id:3};
test('keeps exact checkout key and detects changed bill until terminal server response',async()=>{
 const s=store(),legacy=store(),p={amount:25};const a=await reserveCheckoutAttempt(user,p,s,legacy);
 const b=await reserveCheckoutAttempt(user,p,s,legacy);assert.equal(b.key,a.key);assert.equal(b.changed,false);
 assert.equal((await reserveCheckoutAttempt(user,{amount:30},s,legacy)).changed,true);
 assert.equal(getPendingCheckout(user,s,legacy).key,a.key);
 clearConfirmedCheckout(user,'different',s);assert.equal(getPendingCheckout(user,s,legacy).key,a.key);
 clearConfirmedCheckout(user,a.key,s);assert.equal(getPendingCheckout(user,s,legacy),null);
});
test('status distinguishes saved, unknown, abandoned and unavailable',async()=>{
 const s=store(),legacy=store();const p=await reserveCheckoutAttempt(user,{amount:25},s,legacy);
 assert.deepEqual(await reconcileCheckout(async(name,args)=>{assert.equal(name,'pos_checkout_status');assert.equal(args.p_tenant_id,1);return {data:{status:'saved',order_id:'9'}}},user,p.key),{status:'saved',orderId:9});
 assert.deepEqual(await reconcileCheckout(async()=>({data:{status:'unknown'}}),user,p.key),{status:'unknown'});
 assert.deepEqual(await reconcileCheckout(async()=>{throw Error('offline')},user,p.key),{status:'unavailable'});
 assert.deepEqual(await reconcileCheckout(async(name)=>{assert.equal(name,'pos_checkout_abandon');return {data:{status:'abandoned'}}},user,p.key,true),{status:'abandoned'});
});

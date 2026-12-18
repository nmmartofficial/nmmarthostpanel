import test from 'node:test';
import assert from 'node:assert/strict';
import {activeTiers,loyaltyRows,saveBalance,tierAt} from './loyalty.js';
const tiers=activeTiers([{id:2,min_points:2500},{id:1,min_points:0,max_points:2499}]);
const store={tenant_id:1,company_code:'A'};
const users=[{...store,id:7,name:'Test',phone:'123'}];
test('saved points are independent of order value and cancelled orders',()=>{
  assert.equal(tierAt(tiers,2500).id,2);
  const orders=['delivered','cancelled'].map(order_status=>({user_id:7,total_amount:700,payment_status:'paid',order_status}));
  assert.deepEqual(loyaltyRows([],users,orders,tiers),[]);
  const [row]=loyaltyRows([{user_id:7,points:13}],users,orders,tiers);
  assert.equal(row.total_points,13);
  assert.equal(row.totalSpent,700);
});
test('rejects ambiguous customers and invalid points before writing',async()=>{
  const form={user_mobile:'123',total_points:15};
  await assert.rejects(saveBalance(null,store,[...users,...users],tiers,null,form),/unique/);
  await assert.rejects(saveBalance(null,store,users,tiers,null,{...form,total_points:-1}),/whole/);
});
test('edits require matching current points and backend confirmation',async()=>{
  const filters={};
  const db={from(){return this},update(){return this},eq(k,v){filters[k]=v;return this},
    select(){return this},maybeSingle(){return {data:null}}};
  await assert.rejects(saveBalance(db,store,users,tiers,{id:9,user_id:7,points:15},{total_points:17}),/not confirmed/);
  assert.deepEqual(filters,{id:9,user_id:7,points:15,is_active:true,...store});
});

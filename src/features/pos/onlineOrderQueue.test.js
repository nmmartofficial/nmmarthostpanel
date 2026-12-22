import test from 'node:test';
import assert from 'node:assert/strict';
import { selectCounterOnlineOrders } from './onlineOrderQueue.js';

test('uses actual online identity markers, keeps scope, and disregards legacy pos_counter mislabeling',()=>{
  const user={tenant_id:1,company_code:'NMM001'};
  const online={...user,id:1,order_type:'pos_counter',customer_id:'online-auth',idempotency_payload_hash:'marker',order_status:'pending'};
  const orders=[online,{...online,id:2,order_status:'confirmed',created_at:'2026-12-22'},
    {...online,id:3,tenant_id:2},{...online,id:4,company_code:'OTHER'},
    {...online,id:5,customer_id:null},{...online,id:6,order_status:'delivered'},
    {...online,id:7,cashier_shift_id:19},{...online,id:8,admin_archived_at:'2026-12-22'},
    {...online,id:9,is_deleted:true}, online];
  assert.deepEqual(selectCounterOnlineOrders(orders,user).map(x=>x.id),[2,1]);
  assert.deepEqual(selectCounterOnlineOrders(orders,{}),[]);
});

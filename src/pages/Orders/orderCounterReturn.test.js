import test from 'node:test';
import assert from 'node:assert/strict';
import { counterReturnAvailability } from './orderCounterReturn.js';

const user={id:1,tenant_id:1,company_code:'NMM001',role:'manager'};
const bill={id:1,tenant_id:'1',company_code:'NMM001',order_type:'pos_counter',cashier_admin_user_id:'8',payment_status:'paid',order_status:'delivered'};
test('enables only same-store paid counter bills for admins/managers',()=>{
  assert.deepEqual(counterReturnAvailability(bill,user),{allowed:true});
  for(const patch of [{tenant_id:2},{company_code:'OTHER'},{payment_status:'pending'},
    {is_deleted:true},{admin_archived_at:'2026-12-23'},{order_status:'voided'},
    {cashier_admin_user_id:null},{order_type:'delivery'},
    {customer_id:'linked-customer',idempotency_payload_hash:'web'}]) {
    assert.equal(counterReturnAvailability({...bill,...patch},user).allowed,false);
  }
  assert.match(counterReturnAvailability(bill,{...user,role:'cashier'}).reason,/manager or admin/);
});

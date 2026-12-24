import test from 'node:test';
import assert from 'node:assert/strict';
import {canCorrectOrderContact,getOrderContact,mergeConfirmedContact,orderContactPayload} from './orderContact.js';
const order={id:4,order_status:'pending',payment_status:'unpaid',total_amount:52,customer_name:'Example',customer_phone:'9999999999',shipping_address:'Old Lane'};
test('only authorized staff can correct eligible open, unpaid, unissued orders',()=>{
 const user={role:'admin'};
 assert.equal(canCorrectOrderContact(order,user),true);
 for(const change of [{payment_status:'paid'},{invoice_generated:true},{status:'delivered'},{order_status:'out_for_delivery'},{admin_archived_at:'date'},{is_deleted:true}])
  assert.equal(canCorrectOrderContact({...order,...change},user),false);
 assert.equal(canCorrectOrderContact(order,{role:'cashier'}),false);
});
test('contact payload and merge cannot write billing fields',()=>{
 const details=getOrderContact(order);
 assert.deepEqual(orderContactPayload(order,{...details,name:' New ',total_amount:0,payment_status:'paid'}),{...details,name:'New'});
 assert.throws(()=>orderContactPayload(order,{...details,mobile:'invalid'}));
 const confirmed={id:'4',updated_at:'now',customer_name:'New',user_mobile:'9999999999',customer_phone:'9999999999',delivery_address:'Old Lane',shipping_address:'Old Lane',total_amount:0};
 assert.equal(mergeConfirmedContact(order,confirmed).total_amount,52);
 assert.throws(()=>mergeConfirmedContact(order,{...confirmed,id:'5'}));
});

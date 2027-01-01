import test from 'node:test';
import assert from 'node:assert/strict';
import {exchangeMrpQueue,toSharedMrpRows} from './mrpSharedQueue.js';
const scope={tenantId:1,companyCode:'NM'};
test('only persisted label fields are sent; transient QR is never synchronized',()=>{
 assert.deepEqual(toSharedMrpRows([{queueId:1,quantity:2,productId:8,qrDataUrl:'local',untrusted:'flag'}]),[{queueId:1,productId:8,quantity:2}]);
});
test('clear is an explicit empty queue save using the previous revision',async()=>{
 const db={rpc:async (name,args)=>{
   assert.equal(name,'mrp_strip_queue_exchange');
   assert.deepEqual(args,{p_tenant_id:1,p_company_code:'NM',p_expected_revision:4,p_queue:[]});
   return {data:{revision:5,queue:[],conflict:false}};
 }};
 assert.deepEqual(await exchangeMrpQueue(db,scope,{revision:4,queue:[]}),{revision:5,queue:[],conflict:false});
});
test('a stale save returns authoritative clear, not a retry with the new revision',async()=>{
 let calls=0;
 const db={rpc:async()=>{calls++;return {data:{revision:8,queue:[],conflict:true}};}};
 assert.deepEqual(await exchangeMrpQueue(db,scope,{revision:6,queue:[{queueId:2,productId:7,quantity:1}]}),{revision:8,queue:[],conflict:true});
 assert.equal(calls,1);
});

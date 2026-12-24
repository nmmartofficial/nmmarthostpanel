import test from 'node:test';
import assert from 'node:assert/strict';
import {changeDigitalBill,digitalBillToken,fetchDigitalBills,loadPublicDigitalInvoice,makeDigitalBillUrl} from './digitalBillBackend.js';
test('the public URL sends no bearer token to the web route and requires TLS',()=>{
 const token='abc0'.repeat(16);
 const u=new URL(makeDigitalBillUrl('https://admin.example',token));
 assert.equal(u.pathname,'/bill/view');
 assert.equal(u.search,'');
 assert.equal(digitalBillToken(u.hash),token);
 assert.equal(digitalBillToken('#token=invoice42'),'');
 assert.throws(()=>makeDigitalBillUrl('http://admin.example',token));
});
test('list honors existing POS scope and never invents status or link',async()=>{
 const log=[];
 const db={rpc:async (name,args)=>{log.push([name,args]);return {data:name==='pos_saved_bills'
  ?[{id:'2',order_number:'NM2',customer_mobile:'9999999999'}]:[{id:'2',eligible:true,shareStatus:'pending'}]};}};
 const result=await fetchDigitalBills(db,{tenant_id:1,company_code:'NM'},{from:'2026-12-23',to:'2026-12-24',search:'NM2'});
 assert.deepEqual(log.map(([name])=>name),['pos_saved_bills','admin_digital_bill_status']);
 assert.equal(log[1][1].p_tenant_id,1);
 assert.equal(result.bills[0].eligible,true);
 assert.equal(result.bills[0].invoiceUrl,undefined);
 await assert.rejects(changeDigitalBill(db,{tenant_id:1,company_code:'NM'},2,'issue'));
 assert.equal(await loadPublicDigitalInvoice(db,'guess'),null);
});

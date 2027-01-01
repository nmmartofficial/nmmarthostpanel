import test from 'node:test';
import assert from 'node:assert/strict';
import {canViewCounterLedger,ledgerWindow,summarizeCounterLedger,summarizeCatalogGroups,toPaise,loadCounterLedger,reconcileBill} from './counterSalesLedger.js';

test('catalog groups distinguish unassigned and unavailable products without duplicating lines',()=>{
  const lines=[{id:1,order_id:10,product_id:5,quantity:2,total:'100.25'},
    {id:2,order_id:10,product_id:6,quantity:1,total:20},
    {id:3,order_id:11,product_id:7,quantity:1,total:null}];
  const products=new Map([['5',{brand_id:2,category_id:3,subcategory_id:null}],['6',{brand_id:null,category_id:3}]]);
  const groups=summarizeCatalogGroups([...lines,lines[0]],products,{brand:new Map([['2','Tea Co']]),category:new Map([['3','Grocery']])});
  assert.equal(groups.category.find(r=>r.name==='Grocery').total,12025);
  assert.equal(groups.category.find(r=>r.name==='Grocery').bills,1);
  assert.equal(groups.brand.find(r=>r.name==='Unassigned').total,2000);
  assert.equal(groups.brand.find(r=>r.name==='Product unavailable').incomplete,true);
});

test('report access requires a scoped manager or administrator',async()=>{
  assert.equal(canViewCounterLedger({role:'cashier',tenant_id:1,company_code:'NMM001'}),false);
  assert.equal(canViewCounterLedger({role:'admin',tenant_id:1,company_code:'NMM001'}),true);
  assert.equal(canViewCounterLedger({role:'admin',tenant_id:1}),false);
  await assert.rejects(loadCounterLedger({}, {role:'cashier'},'2026-01-01','2026-01-31'),/access/);
});
test('IST windows include the last day and reject invalid ranges',()=>{
  assert.deepEqual(ledgerWindow('2026-12-31','2026-12-31'),{
    start:'2026-12-31T00:00:00+05:30',end:'2027-01-01T00:00:00+05:30'});
  assert.equal(ledgerWindow('2027-02-29','2027-03-01'),null);
  assert.equal(ledgerWindow('2027-03-01','2027-02-01'),null);
  assert.equal(ledgerWindow('2025-01-01','2027-01-01'),null);
});
test('money preserves missing values and works in paise',()=>{
  assert.equal(toPaise('40.01'),4001);
  assert.equal(toPaise('0'),0);
  assert.equal(toPaise(null),null);
  assert.equal(toPaise(''),null);
});
test('bill and HSN reports use historical snapshots, exclude unpaid and deduplicate',()=>{
  const orders=[
    {id:1,order_number:'B1',created_at:'2026-12-31T19:00:00Z',payment_status:'paid',total_amount:'118.00',total_gst:'18.00',cess_amount:0},
    {id:2,created_at:'2026-12-31T12:00:00Z',payment_status:'pending',total_amount:200},
    {id:3,created_at:'2026-12-31T12:00:00Z',payment_status:'paid',order_status:'void',total_amount:300}
  ];
  const lines=[{id:1,order_id:1,product_id:5,product_name:'Tea',quantity:2,
    hsn_code_snapshot:'0902',gst_percent:18,total:'118.00',gst_amount:'18.00'}];
  const report=summarizeCounterLedger([...orders,orders[0]],[...lines,...lines]);
  assert.equal(report.bills.length,1);
  assert.equal(report.bills[0].day,'2027-01-01');
  assert.equal(report.hsn[0].taxable,10000);
  assert.equal(report.hsn[0].gst,1800);
  assert.equal(report.hsn[0].quantity,2);
  assert.equal(report.months[0].key,'2027-01');
});
test('split tenders reconcile once and unknown receipts remain unverified',()=>{
  const base={created_at:'2026-01-01T00:00:00Z',payment_status:'paid',total_amount:150};
  const r=summarizeCounterLedger([
    {...base,id:1,tenders:{cash:100,upi:50,card:0,return_credit:0}},
    {...base,id:2,tenders:null}
  ],[]);
  assert.equal(r.payments.find(p=>p.key==='cash').total,10000);
  assert.equal(r.payments.find(p=>p.key==='upi').total,5000);
  assert.equal(r.payments.find(p=>p.key==='Unreconciled').incomplete,true);
});
test('missing historical tax is flagged rather than filled from current product data',()=>{
  const r=summarizeCounterLedger([{id:1,created_at:'2026-01-01T00:00:00Z',payment_status:'paid'}],
    [{id:1,order_id:1,product_name:'Item',total:10}]);
  assert.equal(r.hsn[0].incomplete,true);
  assert.equal(r.bills[0].lines[0].taxable,null);
  assert.equal(r.bills[0].total,null);
});
test('loader uses scoped authorized bill RPCs and propagates errors',async()=>{
  const calls=[];
  const db={rpc:async(name,args)=>{
    calls.push([name,args]);
    if(name==='pos_saved_bills') return {data:[{id:'42'}]};
    return {data:{id:'42',order_number:'B42',created_at:'2026-12-01T00:00:00Z',
      payment_status:'paid',total_amount:10,items:[{id:8,quantity:1,total:10}]}};
  }};
  const user={role:'manager',tenant_id:1,company_code:'NMM001'};
  const result=await loadCounterLedger(db,user,'2026-12-01','2026-12-31');
  assert.equal(result.bills.length,1);
  assert.deepEqual(calls.map(c=>c[0]),['pos_saved_bills','pos_saved_bill_invoice']);
  for(const [,args] of calls) {
    assert.equal(args.p_tenant_id,1);
    assert.equal(args.p_company_code,'NMM001');
  }
  await assert.rejects(loadCounterLedger({rpc:async()=>({error:new Error('denied')})},
    user,'2026-12-01','2026-12-31'),/denied/);
});
test('bill reconciliation distinguishes mismatches, missing data and exact matches',()=>{
  const bill={total:12000,gst:1800,discount:500,lines:[{total:11800,gst:1800,discount:500}]};
  const header={delivery_charge:2,round_off:0};
  assert.equal(reconcileBill(bill,header).status,'Matched');
  assert.equal(reconcileBill({...bill,total:12001},header).checks.total,1);
  assert.equal(reconcileBill({...bill,total:12001},header).status,'Mismatch');
  assert.equal(reconcileBill(bill,{delivery_charge:null,round_off:0}).status,'Incomplete');
  assert.equal(reconcileBill({...bill,lines:[]},header).status,'Incomplete');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {canViewCounterLedger,ledgerWindow,summarizeCounterLedger,summarizeCatalogGroups,toPaise,loadCounterLedger,reconcileBill,classifySavedPayment} from './counterSalesLedger.js';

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

test('group drill-down uses stable products, distinct bills and saved barcode evidence',()=>{
  const lines=[
    {id:1,order_id:10,product_id:5,product_name:'Tea',pos_barcode:'000012',quantity:2,total:20},
    {id:2,order_id:10,product_id:5,product_name:'Tea',pos_barcode:'000012',quantity:1,total:10},
    {id:1,order_id:11,product_id:6,product_name:'Tea',pos_barcode:'000099',quantity:1,total:18},
    {id:4,order_id:12,product_id:5,product_name:'Tea renamed',pos_barcode:'000013',quantity:1,total:10},
  ];
  const products=new Map([['5',{brand_id:2,category_id:3,subcategory_id:4}],['6',{brand_id:2,category_id:3}]]);
  const data=summarizeCatalogGroups([...lines,lines[0]],products,{brand:new Map([['2','Tea group']])});
  assert.equal(data.brand[0].bills,3);
  assert.equal(data.brand[0].total,5800);
  assert.deepEqual(data.brand[0].products.map(p=>[p.productId,p.barcode,p.barcodeConflict,p.bills,p.quantity,p.total]),[
    [5,null,true,2,4,4000],[6,'000099',false,1,1,1800],
  ]);
  assert.equal(data.subcategory.find(r=>r.id==='unassigned').products[0].productId,6);
});

test('catalog request excludes lines of unpaid bills, keeps inaccessible products explicit, and stays store scoped',async()=>{
  const seen=[];
  const db={rpc:async(name,args)=>{
    if(name==='pos_saved_bills') return {data:[{id:'42'},{id:'43'}]};
    const paid=args.p_order_id==='42';
    return {data:{id:args.p_order_id,created_at:'2026-12-01T00:00:00Z',payment_status:paid?'paid':'pending',
      items:[{id:1,product_id:paid?7:8,product_name:'Same name',quantity:1,total:10}]}};
  },from(table){const builder={then(resolve){return Promise.resolve({data:[],error:null}).then(resolve);}};
    for(const action of ['select','eq','in'])builder[action]=(...args)=>{seen.push([table,action,...args]);return builder;};
    return builder;
  }};
  const user={role:'admin',tenant_id:1,company_code:'NMM001'};
  const result=await loadCounterLedger(db,user,'2026-12-01','2026-12-31');
  assert.deepEqual(seen,[['products','select','id,brand_id,category_id,subcategory_id'],['products','eq','tenant_id',1],
    ['products','eq','company_code','NMM001'],['products','in','id',['7']]]);
  assert.equal(result.catalogGroups.brand[0].name,'Product unavailable');
  assert.equal(result.catalogGroups.brand[0].products[0].productId,7);
});


test('payment modes count each bill once while tender totals count only their allocated amounts',()=>{
  const base={created_at:'2027-01-01T00:00:00Z',payment_status:'paid'};
  const tender=(cash=0,upi=0,card=0,return_credit=0,wallet=0)=>({cash,upi,card,return_credit,wallet});
  const data=summarizeCounterLedger([
    {...base,id:1,total_amount:100,tenders:{...tender(60,40),cash_tendered:80,cash_change:20}},
    {...base,id:2,total_amount:40,tenders:tender(0,0,0,0,40)},
    {...base,id:3,total_amount:30,tenders:tender(0,0,0,30)},
    {...base,id:4,total_amount:70,payment_status:'credit',payment_method:'credit',tenders:tender(0,0,20)},
    {...base,id:5,total_amount:12,tenders:tender(12)},
    {...base,id:6,total_amount:15,tenders:null}
  ],[]);
  assert.equal(data.paymentModes.reduce((sum,r)=>sum+r.bills,0),6);
  assert.deepEqual(data.paymentModes.filter(r=>r.key==='Split').map(r=>[r.bills,r.total]),[[2,17000]]);
  assert.equal(data.payments.find(r=>r.key==='cash').total,7200);
  assert.equal(data.payments.find(r=>r.key==='wallet').total,4000);
  assert.equal(data.payments.find(r=>r.key==='return_credit').total,3000);
  assert.equal(data.payments.find(r=>r.key==='Customer udhaar').total,5000);
  assert.equal(data.payments.find(r=>r.key==='Unreconciled').bills,1);
  assert.equal(data.payments.filter(r=>!r.incomplete).reduce((n,r)=>n+r.total,0),25200);
});

test('payment report rejects conflicting change evidence, missing receipt and unsupported credit mix',()=>{
  const base={total:10000,payment:'cash',tenders:{cash:80,upi:20,card:0,return_credit:0,wallet:0,
    cash_tendered:100,cash_change:20}};
  assert.equal(classifySavedPayment(base,'paid').mode,'Split');
  assert.equal(classifySavedPayment({...base,tenders:{...base.tenders,cash_change:19}},'paid').parts,null);
  assert.equal(classifySavedPayment({...base,tenders:{...base.tenders,upi:'20.001'}},'paid').parts,null);
  assert.equal(classifySavedPayment({...base,tenders:null},'paid').parts,null);
  assert.equal(classifySavedPayment({...base,total:11000,payment:'credit',tenders:{...base.tenders,wallet:1}},'credit').parts,null);
});

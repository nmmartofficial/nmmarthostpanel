import test from 'node:test';
import assert from 'node:assert/strict';
import { canBillNegativeStock } from './negativeStock.js';
import { includeCounterReturns,loadTouchSaleReport,reportWindow,returnReportWindows,salesPeriodRows,summarizeTouchSale } from './touchSaleReports.js';

test('policy allows only the original NM Mart Touch Sale scope', () => {
  assert.ok(canBillNegativeStock({tenant_id:1,company_code:'NMM001'}));
  assert.ok(!canBillNegativeStock({tenant_id:2,company_code:'NMM001'}));
  assert.ok(!canBillNegativeStock({tenant_id:1,company_code:'OTHER'}));
});
test('day and monthly windows include midnight IST and exclude the next period', () => {
  assert.deepEqual(reportWindow('month','','2026-12'), {
    start:'2026-12-01T00:00:00+05:30',end:'2027-01-01T00:00:00+05:30'
  });
  assert.equal(reportWindow('day','2027-02-29',''),null);
});
test('groups counter bills by IST, excludes void bills and counts each line once', () => {
  const lines = [{id:9,order_id:1,product_id:3,product_name:'Tea',quantity:2,total:'40.01'}];
  const before = {id:1,created_at:'2026-12-21T18:29:59Z',total_amount:40.01};
  const after = {id:2,created_at:'2026-12-21T18:30:00Z',total_amount:25.55,items:[{product_id:3,name:'Tea',quantity:1,total:null}]};
  assert.deepEqual(summarizeTouchSale([before,after,before,{...after,id:3,order_status:'voided'}],[...lines,...lines]),{
    missingItemDetails:0,
    daily:[{day:'2026-12-22',bills:1,gross:2555},{day:'2026-12-21',bills:1,gross:4001}],
    total:{bills:2,gross:6556},items:[{key:'3',name:'Tea',quantity:3,linePaise:4001,missingLineAmounts:1}]
  });
});

test('returns from earlier bills appear on acceptance day, including return-only days', () => {
  const report=includeCounterReturns({daily:[{day:'2026-12-22',bills:1,gross:6500}],total:{bills:1,gross:6500}},
    [{day:'2026-12-22',amount:'15.00',pending:'15.00'},{day:'2026-12-23',amount:'20.01',pending:'0'}]);
  assert.deepEqual(report.total,{bills:1,gross:6500,returns:3501,pending:1500,net:2999});
  assert.equal(report.daily[0].day,'2026-12-23');
  assert.equal(report.daily[0].net,-2001);
  assert.equal(report.daily[1].net,5000);
  assert.throws(()=>includeCounterReturns({daily:[],total:{gross:0}},[{day:'2026-12-22',amount:3,pending:4}]),/Invalid/);
});

test('counter summary filters online provenance server-side without selecting customer address', async () => {
  const calls=[];
  const user={tenant_id:1,company_code:'NMM001',role:'cashier'};
  const db={from(table){
    const builder={then(resolve){return Promise.resolve({data:[],error:null}).then(resolve);}};
    for(const operation of ['select','eq','not','or','gte','lt','order','limit']){
      builder[operation]=(...args)=>{calls.push([table,operation,...args]);return builder;};
    }
    return builder;
  }};
  await loadTouchSaleReport(db,user,reportWindow('day','2027-01-01',''),()=>false);
  assert.ok(calls.some(c=>c.join('|')==='orders|eq|tenant_id|1'));
  assert.ok(calls.some(c=>c.join('|')==='orders|eq|company_code|NMM001'));
  const scope=calls.find(c=>c[0]==='orders'&&c[1]==='or')[2];
  assert.equal(scope,'customer_id.is.null,and(or(idempotency_payload_hash.is.null,idempotency_payload_hash.eq.""),or(idempotency_key.is.null,idempotency_key.eq.""),or(shipping_address.is.null,shipping_address.eq.""))');
  assert.doesNotMatch(calls.find(c=>c[0]==='orders'&&c[1]==='select')[2],/shipping_address|customer_id|idempotency/);
});

test('hourly view uses midnight IST and excludes voided duplicate bills',()=>{
  const record={id:21,total_amount:11.25,created_at:'2026-12-31T18:29:59Z'};
  const next={...record,id:22,created_at:'2026-12-31T18:30:00Z'};
  assert.deepEqual(salesPeriodRows(summarizeTouchSale([record,next,next,{...next,id:23,order_status:'voided'}],[],'hour'),'hour'),[
    {day:'2027-01-01 00:00',bills:1,gross:1125},{day:'2026-12-31 23:00',bills:1,gross:1125}
  ]);
  assert.deepEqual(reportWindow('hour','2027-01-01',''),reportWindow('day','2027-01-01',''));
});
test('calendar-year interval and return slices include leap day and exclude the following year',()=>{
  assert.equal(reportWindow('year','','','202'),null);
  const year=reportWindow('year','','','2028');
  assert.deepEqual(year,{start:'2028-01-01T00:00:00+05:30',end:'2029-01-01T00:00:00+05:30'});
  const windows=returnReportWindows(year,'year');
  assert.equal(windows.length,12);
  assert.equal(windows[1].end,'2028-03-01T00:00:00+05:30');
  assert.equal(windows[11].end,year.end);
  assert.ok(windows.slice(1).every((w,i)=>w.start===windows[i].end));
  const sales=includeCounterReturns({daily:[{day:'2028-02-29',bills:2,gross:7400}],total:{bills:2,gross:7400}},
    [{day:'2028-02-29',amount:3,pending:0},{day:'2028-03-01',amount:5,pending:5}]);
  assert.deepEqual(salesPeriodRows(sales,'year'),[
    {day:'2028-03',bills:0,gross:0,returns:500,net:-500},
    {day:'2028-02',bills:2,gross:7400,returns:300,net:7100}
  ]);
});
test('incomplete monthly returns cannot silently become yearly net sales', async ()=>{
  const user={tenant_id:1,company_code:'NMM001',role:'manager'};
  const invocations=[];
  const db={from(){
    const builder={then(resolve){return Promise.resolve({data:[],error:null}).then(resolve);}};
    for(const method of ['select','eq','not','or','gte','lt','order','limit']) builder[method]=()=>builder;
    return builder;
  },async rpc(name,args){
    invocations.push([name,args]);
    return args.p_from==='2028-02-01'?{error:new Error('offline')}:{data:[]};
  }};
  const summary=await loadTouchSaleReport(db,user,reportWindow('year','','','2028'),()=>false,'year');
  assert.deepEqual(invocations.map(([,args])=>[args.p_from,args.p_to]),[['2028-01-01','2028-02-01'],['2028-02-01','2028-03-01']]);
  assert.equal(summary.returnError,true);
  assert.equal(summary.total.net,undefined);
  invocations.length=0;
  await loadTouchSaleReport(db,user,reportWindow('hour','2028-02-29',''),()=>false,'hour');
  assert.equal(invocations.length,0);
});

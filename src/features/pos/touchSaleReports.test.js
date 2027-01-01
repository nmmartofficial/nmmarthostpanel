import test from 'node:test';
import assert from 'node:assert/strict';
import { canBillNegativeStock } from './negativeStock.js';
import { includeCounterReturns,loadTouchSaleReport,reportWindow,summarizeTouchSale } from './touchSaleReports.js';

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

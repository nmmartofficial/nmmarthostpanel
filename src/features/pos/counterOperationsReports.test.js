import test from 'node:test';
import assert from 'node:assert/strict';
import {creditRecoverySummary,loadCreditRecovery,loadOfferEvidence,loadReturnsRegister} from './counterOperationsReports.js';
import {adminReportCsv} from '../../utils/adminReportCsv.js';

const store={role:'manager',tenant_id:1,company_code:'NMM001'};
test('credit recovery is IST scoped and separates repayments from credit sales and wallets',()=>{
  const v=creditRecoverySummary([
    {id:1,kind:'repayment',created_at:'2026-12-31T18:29:59Z',method:'cash',amount:99},
    {id:2,kind:'repayment',created_at:'2026-12-31T18:30:00Z',method:'cash',amount:'12.25',balance_after:87.75},
    {id:2,kind:'repayment',created_at:'2026-12-31T18:30:00Z',method:'cash',amount:'12.25',balance_after:87.75},
    {id:3,kind:'sale',created_at:'2027-01-01T06:00:00Z',method:'cash',amount:1000},
    {id:4,kind:'repayment',created_at:'2027-01-01T04:00:00Z',method:'wallet',amount:null},
  ],'2027-01-01','2027-01-01');
  assert.deepEqual(v.totals,[{method:'cash',entries:1,amount:1225},{method:'Unverified method',entries:1,amount:null}]);
  assert.equal(v.details[0].balance,8775);
});
test('credit reads stop on malformed cursor and never use cash, repayment or settlement APIs',async()=>{
  const calls=[];
  const first=Array.from({length:100},(_,i)=>({id:String(101-i),kind:'sale'}));
  const db={rpc:async(name,args)=>{calls.push([name,args]);return {data:calls.length===1?first:[{id:'2'}]};}};
  await assert.rejects(loadCreditRecovery(db,store,'17','2027-01-01','2027-01-31'),/cursor/);
  assert.deepEqual(calls.map(([name,args])=>[name,args.p_tenant_id,args.p_company_code,args.p_customer_id,args.p_before]),
    [['pos_credit_history',1,'NMM001','17',null],['pos_credit_history',1,'NMM001','17','2']]);
  await assert.rejects(loadCreditRecovery(db,{...store,role:'cashier'},'17','2027-01-01','2027-01-31'),/scope/);
  assert.equal(calls.length,2);
});
test('returns use monthly exclusive boundaries and never infer paid refunds',async()=>{
  const calls=[];
  const db={rpc:async(name,args)=>{calls.push([name,args]);return {data:[{day:args.p_from,amount:'25.50',pending:'12.00'}]};}};
  const v=await loadReturnsRegister(db,store,'2028-01-30','2028-03-01');
  assert.deepEqual(calls.map(([name,a])=>[name,a.p_from,a.p_to]),[
    ['pos_counter_return_totals','2028-01-30','2028-02-01'],
    ['pos_counter_return_totals','2028-02-01','2028-03-01'],
    ['pos_counter_return_totals','2028-03-01','2028-03-02']
  ]);
  assert.deepEqual(v[0],{day:'2028-03-01',accepted:2550,pending:1200});
  await assert.rejects(loadReturnsRegister({rpc:async()=>({data:[{day:'2028-01-31',amount:10,pending:20}]})},
    store,'2028-01-30','2028-02-05'),/Invalid/);
});
test('offer evidence uses only authorized saved bill IDs, no customer fields, and does not guess absent values',async()=>{
  const calls=[];
  const db={from(table){
    const b={then(accept){return Promise.resolve({data:[{id:1,offer_id:51,coupon_id:null,offer_discount:'4.50',coupon_discount:null}]}).then(accept);}};
    for(const action of ['select','eq','in'])b[action]=(...args)=>{calls.push([table,action,...args]);return b;};
    return b;
  }};
  const v=await loadOfferEvidence(db,store,[{id:'1',number:'A',discount:550},{id:'2',number:'B',discount:null}]);
  assert.equal(v[0].offer,450);
  assert.equal(v[0].coupon,null);
  assert.equal(v[1].offer,null);
  assert.deepEqual(calls,[['orders','select','id,offer_id,coupon_id,pos_combo_id,offer_discount,coupon_discount'],
    ['orders','eq','tenant_id',1],['orders','eq','company_code','NMM001'],['orders','in','id',['1','2']]]);
});
test('internal CSV exports protect spreadsheet text and keep zero distinct from missing',()=>{
  assert.equal(adminReportCsv(['Code','Unknown','Zero'],[['=Unsafe',null,0]]),
    '"Code","Unknown","Zero"\r\n"\'=Unsafe","","0"');
});

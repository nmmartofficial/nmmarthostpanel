import test from 'node:test';
import assert from 'node:assert/strict';
import {canViewDailyClosing,loadDailyClosing,settlementVariance} from './dailyClosing.js';
import {dayKey} from '../../utils/reporting.js';

const admin = {tenant_id:1,company_code:'DEMO',role:'admin'};
const day = '2026-12-23';
const bill = (id, extras={}) => ({id:String(id),total_amount:104.13,order_status:'completed',payment_status:'paid',
  tenders:{cash:33.12,upi:20.01,card:50,return_credit:1}, ...extras});

test('Daily Closing advances past 50 real scoped receipts, not the 51st lookahead',async () => {
  const firstPage=Array.from({length:51},(_,i)=>bill(53-i));
  const queries=[];
  const db={rpc(name,args){
    queries.push([name,args]);
    if(name==='pos_counter_return_totals') return {data:[{day,pending:70}]};
    if(name==='pos_saved_bills') return {data:args.p_before===null?firstPage:[
      bill(3,{tenders:null}),bill(2,{order_status:'voided'}),bill(1,{tenders:{cash:1,upi:20,card:50,return_credit:1}})]};
    throw new Error('Unexpected query');
  }};
  const report=await loadDailyClosing(db,admin,day);
  assert.deepEqual(report.tenders,{verified_bill_count:50,unmatched_bill_count:2,unmatched_bill_amount:208.26,
    cash:1656,upi:1000.5,card:2500,return_credit:50,wallet:0,customer_credit:0});
  assert.equal(report.pending,70);
  assert.deepEqual(queries.filter(([name])=>name==='pos_saved_bills').map(([,args])=>args.p_before),[null,'4']);
  assert.ok(queries.every(([,args])=>args.p_tenant_id===1 && args.p_company_code==='DEMO'));
});

test('wallet collections are separate from cash and customer debt',async()=>{
  const db={rpc(name){
    if(name==='pos_saved_bills')return {data:[bill(1,{total_amount:100,tenders:{cash:0,upi:0,card:0,return_credit:0,wallet:100}})]};
    return {data:[]};
  }};
  const {tenders}=await loadDailyClosing(db,admin,day);
  assert.equal(tenders.wallet,100);
  assert.equal(tenders.cash,0);
  assert.equal(tenders.customer_credit,0);
});

test('customer udhaar is billed separately from collected tenders',async()=>{
  const db={rpc(name){
    if(name==='pos_saved_bills')return {data:[bill(1,{payment_status:'credit',payment_method:'credit',total_amount:100,tenders:{cash:40,upi:0,card:0}})]};
    return {data:[]};
  }};
  const {tenders}=await loadDailyClosing(db,admin,day);
  assert.equal(tenders.customer_credit,60);
  assert.equal(tenders.cash,40);
  assert.equal(tenders.verified_bill_count,0);
  assert.equal(tenders.unmatched_bill_count,0);
});

test('Daily Closing shows missing refund totals and an open own shift independently',async () => {
  const today=dayKey(new Date());
  const db={rpc(name){
    if(name==='pos_counter_return_totals') return {error:new Error('not available')};
    if(name==='pos_cashier_shift_current') return {data:{id:20,status:'open',opening_cash:70}};
    return {data:[]};
  }};
  const report=await loadDailyClosing(db,admin,today);
  assert.equal(report.pending,null);
  assert.equal(report.shift.opening_cash,70);
  assert.equal(report.shiftUnavailable,false);
});

test('Conceals Daily Closing from cashiers; a broken bill feed cannot look like zero sales',async () => {
  const db={rpc(){ return {error:new Error('network unavailable')}; }};
  assert.equal(canViewDailyClosing({...admin,role:'cashier'}),false);
  await assert.rejects(loadDailyClosing(db,{...admin,role:'cashier'},day),/Store manager access/);
  await assert.rejects(loadDailyClosing(db,admin,day),/network unavailable/);
  await assert.rejects(loadDailyClosing(db,admin,'2026-02-30'),/Invalid report date/);
});

test('Manual settlement variance uses exact paise, keeps blank distinct from true zero, and refuses incomplete data', () => {
  assert.equal(settlementVariance(15.55,'15.54',0),-.01);
  assert.equal(settlementVariance(10,'0',0),-10);
  assert.equal(settlementVariance(15.55,'',0),null);
  assert.equal(settlementVariance(15.55,'15.54',1),null);
  assert.equal(settlementVariance(15.55,'-1',0),null);
});

test('Daily Closing does not label malformed refund data as a zero balance', async () => {
  const reported = async data => (await loadDailyClosing({
    rpc: name => ({data:name === 'pos_counter_return_totals' ? data : []})
  },admin,day)).pending;
  assert.equal(await reported(null),null);
  assert.equal(await reported([{day,pending:null}]),null);
  assert.equal(await reported([{day:'2026-12-22',pending:55}]),null);
  assert.equal(await reported([{day,pending:-1}]),null);
  assert.equal(await reported([{day,pending:0}]),0);
  assert.equal(await reported([]),0);
});

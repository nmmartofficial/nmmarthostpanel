import {dayKey} from '../../utils/reporting.js';
import {canViewCounterLedger,ledgerWindow} from './counterSalesLedger.js';
import {reportWindow} from './touchSaleReports.js';

const amount=value=>{
  const raw=String(value??'');
  if(!/^\d{1,13}(?:\.\d{1,2})?$/.test(raw)) return null;
  const [rupees,decimal='']=raw.split('.');
  const cents=Number(rupees)*100+Number(decimal.padEnd(2,'0'));
  return Number.isSafeInteger(cents)?cents:null;
};
const exactId=id=>(typeof id!=='number'||Number.isSafeInteger(id))&&/^[1-9]\d{0,18}$/.test(String(id??''));
const scope=user=>({p_tenant_id:user.tenant_id,p_company_code:user.company_code});
const sums=(value,other)=>value==null||other==null||!Number.isSafeInteger(value+other)?null:value+other;
const groups=['cash','upi','card','Unverified method'];

export function matchReportDay(value,from,to){
  const day=dayKey(value);
  return day!==null&&day>=from&&day<=to;
}

export function creditRecoverySummary(events,from,to){
  const totals=new Map(),seen=new Set(),details=[];
  for(const e of events){
    if(e?.kind!=='repayment'||!matchReportDay(e.created_at,from,to))continue;
    if(!exactId(e.id)||seen.has(String(e.id)))continue;
    seen.add(String(e.id));
    const method=['cash','upi','card'].includes(e.method)?e.method:'Unverified method';
    const row=totals.get(method)??{method,entries:0,amount:0};
    const collected=amount(e.amount);
    row.entries++;row.amount=sums(row.amount,collected);
    totals.set(method,row);
    details.push({id:String(e.id),day:dayKey(e.created_at),method,amount:collected,balance:amount(e.balance_after)});
  }
  return {totals:groups.filter(k=>totals.has(k)).map(k=>totals.get(k)),details};
}

export async function loadCreditRecovery(db,user,customer,from,to,cancelled=()=>false){
  if(!canViewCounterLedger(user)||!exactId(customer)||!ledgerWindow(from,to))throw new Error('Invalid credit report scope.');
  const events=[];
  let before=null;
  for(let i=0;i<100&&!cancelled();i++){
    const {data,error}=await db.rpc('pos_credit_history',{...scope(user),p_customer_id:customer,p_before:before});
    if(error||!Array.isArray(data)||data.length>100)throw new Error('Credit history unavailable.');
    for(const e of data){
      if(!exactId(e?.id)||(before!==null&&BigInt(e.id)>=BigInt(before)))throw new Error('Invalid credit cursor.');
      before=String(e.id);
      events.push(e);
    }
    if(data.length<100)return creditRecoverySummary(events,from,to);
  }
  throw new Error('Credit history did not finish. No partial totals were exported.');
}

export async function loadReturnsRegister(db,user,from,to,cancelled=()=>false){
  const window=ledgerWindow(from,to);
  if(!canViewCounterLedger(user)||!window)throw new Error('Invalid return report scope.');
  const rows=[],seen=new Set(), end=window.end.slice(0,10);
  let fromDay=from;
  while(fromDay<end&&!cancelled()){
    const month=reportWindow('month','',fromDay.slice(0,7));
    const toDay=month.end.slice(0,10)<end?month.end.slice(0,10):end;
    const {data,error}=await db.rpc('pos_counter_return_totals',{...scope(user),p_from:fromDay,p_to:toDay});
    if(error||!Array.isArray(data))throw new Error('Returns coverage incomplete.');
    for(const r of data){
      const accepted=amount(r.amount),pending=amount(r.pending);
      if(typeof r.day!=='string'||dayKey(r.day)!==r.day||r.day<fromDay||r.day>=toDay||seen.has(r.day)||
        accepted==null||pending==null||pending>accepted) throw new Error('Invalid return totals.');
      seen.add(r.day);rows.push({day:r.day,accepted,pending});
    }
    fromDay=toDay;
  }
  if(cancelled())throw new Error('Report cancelled.');
  return rows.sort((a,b)=>b.day.localeCompare(a.day));
}

export function renderOfferEvidence(bills, records){
  const map=new Map(records.filter(r=>exactId(r.id)).map(r=>[String(r.id),r]));
  return bills.map(b=>{
    const row=map.get(b.id);
    return {id:b.id,number:b.number,day:b.day,offerId:row?.offer_id??null,couponId:row?.coupon_id??null,comboId:row?.pos_combo_id??null,
      offer:amount(row?.offer_discount),coupon:amount(row?.coupon_discount),billedDiscount:b.discount};
  });
}
export async function loadOfferEvidence(db,user,bills,cancelled=()=>false){
  if(!canViewCounterLedger(user)||!Array.isArray(bills)||bills.some(b=>!exactId(b.id)))throw new Error('Invalid offer report scope.');
  const allowed=new Set(bills.map(b=>String(b.id))), found=[];
  for(let i=0;i<bills.length;i+=100){
    if(cancelled())throw new Error('Report cancelled.');
    const ids=bills.slice(i,i+100).map(b=>b.id);
    const {data,error}=await db.from('orders').select('id,offer_id,coupon_id,pos_combo_id,offer_discount,coupon_discount')
      .eq('tenant_id',user.tenant_id).eq('company_code',user.company_code).in('id',ids);
    if(error||!Array.isArray(data)||data.some(r=>!allowed.has(String(r.id))))throw new Error('Offer evidence unavailable.');
    found.push(...data);
  }
  return renderOfferEvidence(bills,found);
}

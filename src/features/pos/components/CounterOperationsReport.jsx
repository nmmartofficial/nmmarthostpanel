import React,{useEffect,useMemo,useState} from 'react';
import {dayKey} from '../../../utils/reporting';
import {ledgerWindow} from '../counterSalesLedger';
import {loadCreditRecovery,loadOfferEvidence,loadReturnsRegister} from '../counterOperationsReports';
import CounterReportExport,{useCounterPrintRegion} from './CounterReportExport';

const inr=value=>value==null?null:value/100;
const creditHeaders=['Date (IST)','Ledger entry','Recorded method','Collection (INR)','Balance after (INR)'];
const returnHeaders=['Accepted date (IST)','Returns accepted (INR)','Pending on those returns (INR)'];
const offerHeaders=['Bill','Date (IST)','Saved offer ID','Saved coupon ID','Saved combo ID','Saved offer discount (INR)','Saved coupon discount (INR)','Total saved bill discount (INR)'];

function ReportTable({title,headers,rows,filename,from,to,readiness}) {
  const region=useCounterPrintRegion();
  return <>
    <CounterReportExport title={title} headers={headers} rows={rows} filename={filename}
      from={from} to={to} region={region}/>
    <div id={region} className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <caption className="pb-2 text-left font-bold">{title} · {from} to {to}</caption>
        <thead><tr>{headers.map(h=><th scope="col" key={h} className="border-b p-2">{h}</th>)}</tr></thead>
        <tbody>{rows.map((row,i)=><tr key={i} className="border-b">{row.map((cell,j)=>
          <td key={j} className="p-2">{cell??'Unavailable'}</td>)}</tr>)}</tbody>
      </table>
      {!rows.length&&<p>{readiness?'No records in this period.':'No complete data available.'}</p>}
    </div>
  </>;
}

export default function CounterOperationsReport({db,user,type,bills,from,to,refresh}){
  const [result,setResult]=useState(null);
  const key=useMemo(()=>JSON.stringify([user?.tenant_id,user?.company_code,user?.id,from,to,type,refresh]),[user,from,to,type,refresh]);
  const active=result?.key===key?result:null;
  useEffect(()=>{
    if(type==='offers'&&!bills)return;
    let stale=false;
    const request=type==='returns'?loadReturnsRegister(db,user,from,to,()=>stale):loadOfferEvidence(db,user,bills,()=>stale);
    request.then(data=>{if(!stale)setResult({key,data});},
      ()=>{if(!stale)setResult({key,error:'Report coverage could not be verified. Refresh to try again.'});});
    return ()=>{stale=true;};
  },[db,user,type,bills,from,to,key]);
  const returns=type==='returns',title=returns?'Accepted returns and pending refunds':'Offer, combo and coupon evidence';
  const rows=(active?.data??[]).map(r=>returns?[r.day,inr(r.accepted),inr(r.pending)]:
    [r.number,r.day,r.offerId==null?null:String(r.offerId),r.couponId==null?null:String(r.couponId),r.comboId==null?null:String(r.comboId),
      inr(r.offer),inr(r.coupon),inr(r.billedDiscount)]);
  return <section className="space-y-3">
    <h3 className="font-bold">{title}</h3>
    <p className="text-sm text-slate-600">{returns?'Amounts are grouped by the date the return was accepted. Pending is not paid; the report does not infer payouts or GST credit notes.':'Uses the saved bill’s own offer and coupon fields. Blank evidence does not mean an offer was never applied. Returns and bill-level discounts are not allocated to individual promotions.'}</p>
    {!active&&<p role="status">Loading report…</p>}
    {active?.error&&<p role="alert">{active.error}</p>}
    {active?.data&&<ReportTable title={title} headers={returns?returnHeaders:offerHeaders} rows={rows}
      filename={'nmmart-'+type+'-'+from+'-'+to} from={from} to={to} readiness/>}
  </section>;
}

export function CreditRecoveryPanel({db,user,customer,refresh}){
  const today=dayKey(new Date());
  const [from,setFrom]=useState(today.slice(0,7)+'-01'),[to,setTo]=useState(today);
  const [result,setResult]=useState(null);
  const valid=!!ledgerWindow(from,to);
  const key=JSON.stringify([user?.tenant_id,user?.company_code,user?.id,customer,from,to,refresh]);
  const active=result?.key===key?result:null;
  useEffect(()=>{
    if(!valid||!customer)return;
    let stale=false;
    loadCreditRecovery(db,user,customer,from,to,()=>stale).then(data=>{if(!stale)setResult({key,data});},
      ()=>{if(!stale)setResult({key,error:'Complete recovery history could not be verified.'});});
    return ()=>{stale=true;};
  },[db,user,customer,from,to,key,valid]);
  const rows=(active?.data?.details??[]).map(r=>[r.day,r.id,r.method,inr(r.amount),inr(r.balance)]);
  return <section className="space-y-3 rounded-lg border p-3">
    <h3 className="font-bold">Credit recovery report</h3>
    <p className="text-sm">Recorded repayments for this customer. These are not new sales or verified bank settlements.</p>
    <div className="flex flex-wrap gap-3">
      <label>From <input className="rounded border p-2" type="date" value={from} onChange={e=>setFrom(e.target.value)}/></label>
      <label>To <input className="rounded border p-2" type="date" value={to} onChange={e=>setTo(e.target.value)}/></label>
    </div>
    {!valid?<p role="alert">Choose valid dates within 366 days.</p>:!active&&<p role="status">Loading recorded collections…</p>}
    {active?.error&&<p role="alert">{active.error}</p>}
    {active?.data&&<>
      {active.data.totals.map(t=><p key={t.method}>{t.method.toUpperCase()}: {t.entries} repayment(s) · {t.amount==null?'Unavailable':(t.amount/100).toLocaleString('en-IN',{style:'currency',currency:'INR'})}</p>)}
      <ReportTable title="Credit recovery report" headers={creditHeaders} rows={rows}
        filename={'nmmart-credit-recovery-'+customer+'-'+from+'-'+to} from={from} to={to} readiness/>
    </>}
  </section>;
}

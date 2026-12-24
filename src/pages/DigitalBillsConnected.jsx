import React,{useCallback,useEffect,useRef,useState} from 'react';
import {supabase} from '../supabase';
import {dayKey} from '../utils/reporting';
import {changeDigitalBill,digitalBillToken,fetchDigitalBills,loadStaffDigitalInvoice,makeDigitalBillUrl} from '../utils/digitalBillBackend';
import {downloadInvoicePdf} from '../utils/publicInvoicePdf';
import DigitalBillsView from './DigitalBillsView';

const button='rounded border border-slate-300 bg-white px-3 py-2 text-sm font-bold disabled:opacity-50';

export default function DigitalBillsConnected({currentUser}) {
  const today=dayKey(new Date());
  const [form,setForm]=useState({from:today,to:today,search:''});
  const [query,setQuery]=useState({...form,run:0});
  const [bills,setBills]=useState([]);
  const [links,setLinks]=useState({});
  const [hasMore,setHasMore]=useState(false);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState('');
  const pending=useRef(0);
  const tenant=currentUser?.tenant_id, company=currentUser?.company_code, id=currentUser?.id;
  const scoped={tenant_id:tenant,company_code:company,id};
  const connected=Boolean(tenant&&company&&id);
  const load=useCallback(async (before=null)=>{
    const key=++pending.current;
    setLoading(true);setError('');
    if(!before){setBills([]);setHasMore(false);}
    try {
      const result=await fetchDigitalBills(supabase,{tenant_id:tenant,company_code:company,id},{...query,before});
      if(key===pending.current){setBills(previous=>before?[...previous,...result.bills]:result.bills);setHasMore(result.hasMore);}
    } catch {
      if(key===pending.current)setError('Could not load saved counter bills. Check the dates and retry.');
    } finally {if(key===pending.current)setLoading(false);}
  },[tenant,company,id,query]);
  useEffect(()=>{if(connected)void load();return()=>{pending.current++;};},[connected,load]);

  const search=event=>{
    event.preventDefault();
    if(!form.from||!form.to||form.from>form.to||new Date(form.to)-new Date(form.from)>366*86400000){
      setError('Choose valid dates within one year.');return;
    }
    setQuery({...form,search:form.search.trim(),run:query.run+1});
  };
  const create=async bill=>{
    const result=await changeDigitalBill(supabase,scoped,bill.id,'issue');
    setLinks(all=>({...all,[bill.id]:{url:makeDigitalBillUrl(window.location.origin,result.token),expiresAt:result.expiresAt}}));
    setBills(all=>all.map(row=>row.id===bill.id?{...row,expiresAt:result.expiresAt,shareStatus:'pending'}:row));
  };
  const mark=async bill=>{
    await changeDigitalBill(supabase,scoped,bill.id,'mark',digitalBillToken(new URL(bill.invoiceUrl).hash));
    setBills(all=>all.map(row=>row.id===bill.id?{...row,shareStatus:'initiated'}:row));
  };
  const revoke=async bill=>{
    await changeDigitalBill(supabase,scoped,bill.id,'revoke');
    setLinks(all=>({...all,[bill.id]:null}));
    setBills(all=>all.map(row=>row.id===bill.id?{...row,expiresAt:null,shareStatus:'pending'}:row));
  };
  const rows=bills.map(b=>({...b,invoiceUrl:b.eligible&&links[b.id]?.expiresAt===b.expiresAt&&new Date(b.expiresAt)>new Date()?links[b.id]?.url||'':''}));

  return <div className="flex h-full min-h-0 flex-col">
    <form onSubmit={search} className="m-3 flex shrink-0 flex-wrap items-end gap-2 rounded border bg-slate-50 p-3">
      {[['from','From'],['to','To']].map(([key,label])=><label key={key} className="text-xs font-bold">{label} (IST)
        <input required type="date" value={form[key]} onChange={e=>setForm({...form,[key]:e.target.value})} className="block rounded border bg-white p-2"/>
      </label>)}
      <label className="text-xs font-bold">Bill no. / mobile
        <input type="search" maxLength={80} value={form.search} onChange={e=>setForm({...form,search:e.target.value})} className="block rounded border bg-white p-2"/>
      </label>
      <button className={button} disabled={!connected||loading}>Search saved bills</button>
      <span className="text-xs text-slate-600">Paid counter bills only.</span>
    </form>
    <div className="min-h-0 flex-1">
      <DigitalBillsView bills={rows} backendConnected={connected} serverSearch loading={loading} loadError={error}
        onRefresh={()=>load()} onCreateLink={create} onMarkShareInitiated={mark} onRevokeLink={revoke}
        onDownloadPdf={async bill=>downloadInvoicePdf(await loadStaffDigitalInvoice(supabase,scoped,bill.id))}/>
    </div>
    {hasMore&&<button className={button+' m-3 self-start'} type="button" disabled={loading} onClick={()=>void load(bills.at(-1)?.id)}>More saved bills</button>}
  </div>;
}

import React,{useEffect,useState} from 'react';
import {supabase} from '../../../supabase';
import CounterReportExport,{useCounterPrintRegion} from './CounterReportExport';

export default function CounterStockAudit({user,from,to,refresh}) {
  const region=useCounterPrintRegion();
  const [rows,setRows]=useState([]),[busy,setBusy]=useState(true),[error,setError]=useState('');
  const [more,setMore]=useState(false);
  const scope={p_tenant_id:user.tenant_id,p_company_code:user.company_code,p_from:from,p_to:to};
  const load=async(cursor=null)=>{
    const {data,error}=await supabase.rpc('pos_counter_stock_audit',{...scope,
      p_before:cursor?.at??null,p_before_key:cursor?.key??null});
    if(error||!Array.isArray(data))throw new Error();
    return data;
  };
  useEffect(()=>{
    let active=true;setRows([]);setMore(false);setBusy(true);setError('');
    load().then(data=>{if(active){setRows(data.slice(0,100));setMore(data.length>100);setBusy(false);}},
      ()=>{if(active){setError('Counter stock audit unavailable. Use Stock report → Stock movement history for the existing inventory log.');setBusy(false);}});
    return ()=>{active=false;};
    // Scope and date changes invalidate the previous request.
  },[user.tenant_id,user.company_code,from,to,refresh]);
  const next=async()=>{
    if(busy||!rows.length)return;
    setBusy(true);setError('');
    try {const data=await load(rows.at(-1));setRows(r=>[...r,...data.slice(0,100)]);setMore(data.length>100);}
    catch {setError('Could not load more stock movements.');}
    finally {setBusy(false);}
  };
  return <section className="space-y-3">
    <h3 className="font-bold">Stock movement audit</h3>
    <p className="text-sm text-slate-600">Counter sales, sellable returns and recorded damaged or discarded items. Non-sellable items do not increase saleable stock.</p>
    {error&&<p role="alert" className="text-red-800">{error}</p>}
    {busy&&<p role="status">Loading stock movements…</p>}
    {rows&&!more&&!busy&&!error&&<CounterReportExport title="Counter stock movement audit" filename={'nmmart-stock-audit-'+from+'-'+to} from={from} to={to} region={region} headers={['Time (IST)', 'Product ID', 'Movement', 'Quantity', 'Before', 'After', 'Reference', 'Check']} rows={rows.map(r=>[new Date(r.at).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'}),String(r.product_id??''),r.kind,r.quantity??null,r.old_stock??null,r.new_stock??null,r.reference_id==null?null:String(r.reference_id),r.status??null])}/>}
    <div id={region} className="overflow-x-auto"><table className="w-full text-left text-sm">
      <thead><tr>{['Time (IST)','Product ID','Movement','Quantity','Before','After','Reference','Check'].map(h=><th key={h} className="border-b p-2">{h}</th>)}</tr></thead>
      <tbody>{rows.map(r=><tr key={r.key} className="border-b">
        <td className="p-2">{new Date(r.at).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})}</td>
        {[r.product_id,r.kind,r.quantity,r.old_stock,r.new_stock,r.reference_id,r.status].map((v,i)=><td key={i} className="p-2">{v??'—'}</td>)}
      </tr>)}</tbody>
    </table></div>
    {!busy&&!error&&!rows.length&&<p>No recorded movements for these dates.</p>}
    {more&&<p>Load all movement pages before exporting.</p>}
    {more&&<button type="button" disabled={busy} className="rounded border px-3 py-2" onClick={()=>void next()}>More movements</button>}
  </section>;
}

import React,{useEffect,useState} from 'react';
import {toPaise} from '../counterSalesLedger';
import CounterReportExport,{useCounterPrintRegion} from './CounterReportExport';

export default function CounterTaxReport({db,user,from,to,refresh}) {
  const region=useCounterPrintRegion();
  const [rows,setRows]=useState(null),[error,setError]=useState('');
  useEffect(()=>{
    let active=true;setRows(null);setError('');
    (async()=>{
      const all=[];let before=null;
      for(let page=0;active;page++) {
        if(page>=200)throw new Error();
        const {data,error}=await db.rpc('pos_counter_tax_report',{p_tenant_id:user.tenant_id,
          p_company_code:user.company_code,p_from:from,p_to:to,p_before:before});
        if(error||!Array.isArray(data)||data.length>101)throw new Error();
        all.push(...data.slice(0,100));
        if(data.length<=100)break;
        const next=data[99].line_id;
        if(!/^[1-9]\d*$/.test(String(next))||(before!=null&&BigInt(next)>=BigInt(before)))throw new Error();
        before=next;
      }
      const groups=new Map();
      for(const l of all) {
        const key=JSON.stringify([l.hsn,l.gst_percent,l.tax_kind||'unknown']);
        const r=groups.get(key)||{hsn:l.hsn||'Unknown',rate:l.gst_percent,kind:l.tax_kind||'unknown',
          gst:0,cgst:0,sgst:0,igst:0,cess:0,incomplete:false};
        for(const [k,v] of Object.entries({gst:l.gst_amount,cgst:l.cgst_amount,sgst:l.sgst_amount,
          igst:l.igst_amount,cess:l.cess_amount})) {
          const n=toPaise(v);
          if(n!=null)r[k]+=n;
          else if(k==='gst'||k==='cess'||r.kind==='unknown'||(r.kind==='intra'&&['cgst','sgst'].includes(k))||
            (r.kind==='inter'&&k==='igst'))r.incomplete=true;
        }
        if(r.kind==='unknown')r.incomplete=true;
        groups.set(key,r);
      }
      if(active)setRows([...groups.values()]);
    })().catch(()=>{if(active)setError('Tax report unavailable. Check access and database setup.');});
    return ()=>{active=false;};
  },[db,user.tenant_id,user.company_code,from,to,refresh]);
  const money=n=>(n/100).toLocaleString('en-IN',{style:'currency',currency:'INR'});
  return <section className="space-y-3"><h3 className="font-bold">GST breakdown by HSN</h3>
    <p className="text-sm">Saved sale amounts before returns. Unknown supply type or missing historical splits require review. JSON is an internal report, not a GST portal filing.</p>
    {error&&<p role="alert">{error}</p>}{!rows&&!error&&<p role="status">Loading tax report…</p>}
    {rows&&!error&&<CounterReportExport title="Internal GST breakdown by HSN" filename={'nmmart-tax-'+from+'-'+to} from={from} to={to} region={region} headers={['HSN', 'GST %', 'Supply', 'GST (INR)', 'CGST (INR)', 'SGST (INR)', 'IGST (INR)', 'Cess (INR)']} rows={rows.map(r=>[String(r.hsn),r.rate??null,r.kind,...['gst','cgst','sgst','igst','cess'].map(k=>r.incomplete?null:r[k]/100)])}/>}
    {rows&&<div id={region} className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr>
      {['HSN','GST %','Supply','GST','CGST','SGST','IGST','Cess'].map(h=><th key={h} className="p-2">{h}</th>)}
    </tr></thead><tbody>{rows.map((r,i)=><tr key={i} className="border-t">
      {[r.hsn,r.rate??'Unknown',r.kind,...['gst','cgst','sgst','igst','cess'].map(k=>r.incomplete?'Review':money(r[k]))]
        .map((v,j)=><td key={j} className="p-2">{v}</td>)}</tr>)}</tbody></table></div>}
  </section>;
}

import React,{useEffect,useState} from 'react';
import {loadCostReport} from '../counterCostReport';
import CounterReportExport,{useCounterPrintRegion} from './CounterReportExport';

const money=n=>n==null?'Unavailable':(n/100).toLocaleString('en-IN',{style:'currency',currency:'INR'});
export default function CounterCostReport({db,user,from,to,refresh}) {
  const region=useCounterPrintRegion();
  const [rows,setRows]=useState(null),[error,setError]=useState(''),[version,setVersion]=useState(0);
  const [product,setProduct]=useState(''),[cost,setCost]=useState(''),[confirmed,setConfirmed]=useState(false);
  const [message,setMessage]=useState(''),[saving,setSaving]=useState(false);
  useEffect(()=>{
    let active=true;setRows(null);setError('');
    loadCostReport(db,user,from,to).then(r=>{if(active)setRows(r);},
      ()=>{if(active)setError('Cost report unavailable. Check access and database setup.');});
    return ()=>{active=false;};
  },[db,user.tenant_id,user.company_code,from,to,refresh,version]);
  const save=async e=>{
    e.preventDefault();
    if(!confirmed||!/^\d+$/.test(product)||!/^\d+(\.\d{1,4})?$/.test(cost)||Number(cost)<=0)return;
    setSaving(true);setMessage('');
    try {
      const {error}=await db.rpc('pos_verify_unit_cost',{p_tenant_id:user.tenant_id,p_company_code:user.company_code,
        p_product_id:product,p_unit_cost:cost});
      if(error)throw error;
      setMessage('Verified cost saved for future sales. Earlier bills remain unchanged.');
      setProduct('');setCost('');setConfirmed(false);setVersion(v=>v+1);
    } catch {setMessage('Cost could not be saved. Check the product ID and access.');}
    finally {setSaving(false);}
  };
  const complete=rows?.every(r=>r.profit!=null);
  const revenue=rows?.reduce((n,r)=>n+r.revenue,0), costTotal=rows?.reduce((n,r)=>n+r.cost,0);
  return <section className="space-y-3">
    <h3 className="font-bold">Product margin and gross profit</h3>
    <p className="text-sm text-slate-600">Sales before returns, excluding GST and cess. Uses verified unit costs captured at sale time. Missing costs remain unavailable. This is not net profit.</p>
    <form onSubmit={save} className="flex flex-wrap items-end gap-3 rounded border p-3">
      <label>Product ID<input required value={product} onChange={e=>setProduct(e.target.value)} className="block rounded border p-2"/></label>
      <label>Tax-exclusive unit cost (₹)<input required value={cost} onChange={e=>setCost(e.target.value)} className="block rounded border p-2"/></label>
      <label><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> I verified this cost</label>
      <button disabled={saving||!confirmed} className="rounded bg-blue-700 px-3 py-2 text-white disabled:opacity-50">Save verified cost</button>
      {message&&<p role="status">{message}</p>}
    </form>
    {error&&<p role="alert">{error}</p>}
    {!rows&&!error&&<p role="status">Loading cost report…</p>}
    {rows&&!error&&<CounterReportExport title="Gross profit before returns" filename={'nmmart-cost-'+from+'-'+to} from={from} to={to} region={region} headers={['Product', 'Quantity', 'Verified revenue (INR)', 'COGS (INR)', 'Gross profit (INR)', 'Margin %', 'Unverified lines']} rows={rows.map(r=>[r.name,r.quantity,r.unverified?null:r.revenue/100,r.unverified?null:r.cost/100,r.profit==null?null:r.profit/100,r.margin,r.unverified])}/>}
    {rows&&<><p className="font-bold">Gross profit {complete?money(revenue-costTotal):'Unavailable — incomplete cost coverage'}</p>
      <div id={region} className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr>
        {['Product','Qty','Verified revenue','COGS','Gross profit','Margin','Unverified lines'].map(h=><th key={h} className="border-b p-2">{h}</th>)}
      </tr></thead><tbody>{rows.map(r=><tr key={r.id} className="border-b">
        {[(r.name+' · ID '+r.id),r.quantity,r.unverified?'Incomplete':money(r.revenue),r.unverified?'Unavailable':money(r.cost),
          money(r.profit),r.margin==null?'Unavailable':r.margin.toFixed(2)+'%',r.unverified].map((v,i)=><td key={i} className="p-2">{v}</td>)}
      </tr>)}</tbody></table></div>{!rows.length&&<p>No sales in this period.</p>}</>}
  </section>;
}

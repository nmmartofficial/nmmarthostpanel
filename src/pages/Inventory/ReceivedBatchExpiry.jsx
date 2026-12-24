import React, {useEffect,useRef,useState} from 'react';
import {supabase} from '../../supabase';
import {dayKey,shiftDay} from '../../utils/reporting';
import {downloadAdminReportCsv} from '../../utils/adminReportCsv';

const roles=new Set(['admin','super_admin','manager']);
export const canReadReceivedBatches = user=>roles.has(String(user?.role??'').toLowerCase()) && Boolean(user?.tenant_id&&user?.company_code);
const pagesize=50;
const cols=['Product','Barcode','Batch','Expiry date','Received quantity','Purchase ID'];
const values=row=>[row.product_name_snapshot||'Unnamed product',row.barcode_snapshot,row.batch_number,row.expiry_date,
  row.quantity==null?'Unknown':Number(row.quantity),String(row.purchase_id??'')];

export default function ReceivedBatchExpiry({currentUser}) {
  const [range,setRange]=useState('30');
  const [records,setRecords]=useState([]);
  const [more,setMore]=useState(false);
  const [refresh,setRefresh]=useState(0);
  const [state,setState]=useState('loading');
  const token=useRef(0);
  const scope=JSON.stringify([currentUser?.tenant_id,currentUser?.company_code,currentUser?.id]);
  const allowed=canReadReceivedBatches(currentUser);
  const today=dayKey(new Date(),'Asia/Kolkata');
  const endpoint=range==='expired'?shiftDay(today,-1):shiftDay(today,Number(range));
  async function load(after=null) {
    const stamp=++token.current;
    setState('loading');
    if(after==null){setRecords([]);setMore(false);}
    try {
      let query=supabase.from('purchase_items')
        .select('id,purchase_id,quantity,product_name_snapshot,barcode_snapshot,batch_number,expiry_date')
        .eq('tenant_id',currentUser.tenant_id).eq('company_code',currentUser.company_code)
        .not('expiry_date','is',null).lte('expiry_date',endpoint).order('id').limit(pagesize+1);
      if(range!=='expired')query=query.gte('expiry_date',today);
      if(after!=null)query=query.gt('id',after);
      const {data,error}=await query;
      if(stamp!==token.current)return;
      if(error||!Array.isArray(data))throw new Error('Could not load purchase batch records.');
      setRecords(prev=>after==null?data.slice(0,pagesize):[...prev,...data.slice(0,pagesize)]);
      setMore(data.length>pagesize);setState('ready');
    }catch{if(stamp===token.current)setState('error');}
  }
  useEffect(()=>{if(allowed)void load();return ()=>{token.current++;};},[scope,allowed,range,refresh,endpoint,today]);
  if(!allowed)return null;
  return <section className="space-y-3 rounded-xl border bg-white p-4" aria-label="Received batch expiry">
    <h3 className="font-black">Received Batch Expiry</h3>
    <p className="text-sm text-slate-700">These are purchase records. Quantities are what was received, not what is still in stock. Verify the physical batch before removing stock.</p>
    <div className="flex flex-wrap gap-2">
      <label>Expiry period <select className="rounded border p-2" value={range} onChange={event=>setRange(event.target.value)}>
        <option value="30">Today through next 30 days</option><option value="7">Today through next 7 days</option><option value="90">Today through next 90 days</option><option value="expired">Before today</option>
      </select></label>
      <button type="button" className="rounded border px-3" disabled={state==='loading'} onClick={()=>setRefresh(v=>v+1)}>Refresh</button>
      <button type="button" className="rounded border px-3" disabled={!records.length||state==='loading'}
        onClick={()=>downloadAdminReportCsv('nmmart-received-batches.csv',cols,records.map(values))}>Export loaded rows CSV</button>
    </div>
    {state==='loading'&&<p role="status">Loading saved batches…</p>}
    {state==='error'&&<p role="alert">Could not load saved batches. Refresh to try again.</p>}
    {state==='ready'&&!records.length&&<p>No saved batches have an expiry in this period.</p>}
    {records.length>0&&<div className="overflow-x-auto"><table className="w-full text-left text-sm">
      <thead><tr>{cols.map(name=><th key={name} className="p-2">{name}</th>)}</tr></thead>
      <tbody>{records.map(row=><tr key={row.id} className="border-t">{values(row).map((value,i)=><td key={i} className="p-2">{value??'—'}</td>)}</tr>)}</tbody>
    </table></div>}
    {more&&<button type="button" className="rounded border p-2" disabled={state==='loading'} onClick={()=>void load(records.at(-1)?.id)}>Load more</button>}
  </section>;
}

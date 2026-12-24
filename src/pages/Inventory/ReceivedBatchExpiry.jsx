import React, {useEffect,useRef,useState} from 'react';
import {supabase} from '../../supabase';
import {dayKey} from '../../utils/reporting';
import {batchCoverage,batchPurchaseQuery,batchCountSheetColumns,batchCountSheetRow} from '../../utils/purchaseBatchCoverage';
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
  const reviewingReceipts=range==='received90';
  const coverage=batchCoverage(records);
  async function load(after=null) {
    const stamp=++token.current;
    setState('loading');
    if(after==null){setRecords([]);setMore(false);}
    try {
      const {data,error}=await batchPurchaseQuery(supabase,{tenant:currentUser.tenant_id,
        company:currentUser.company_code,range,today,after,limit:pagesize+1});
      if(stamp!==token.current)return;
      if(error||!Array.isArray(data))throw new Error('Could not load purchase batch records.');
      setRecords(prev=>after==null?data.slice(0,pagesize):[...prev,...data.slice(0,pagesize)]);
      setMore(data.length>pagesize);setState('ready');
    }catch{if(stamp===token.current)setState('error');}
  }
  useEffect(()=>{if(allowed)void load();return ()=>{token.current++;};},[scope,allowed,range,refresh,today]);
  if(!allowed)return null;
  return <section className="space-y-3 rounded-xl border bg-white p-4" aria-label="Received batch review">
    <h3 className="font-black">Received Batch Review</h3>
    <p className="text-sm text-slate-700">These are purchase records. Quantities are what was received, not what is still in stock. Verify the physical batch before removing stock. The same batch may appear on multiple purchase lines: count it once, not once per line.</p>
    <div className="flex flex-wrap gap-2">
      <label>Report range <select className="rounded border p-2" value={range} onChange={event=>setRange(event.target.value)}>
        <option value="30">Today through next 30 days</option><option value="7">Today through next 7 days</option><option value="90">Today through next 90 days</option><option value="expired">Expired before today</option><option value="received90">Purchase lines recorded in the last 90 days (includes missing details)</option>
      </select></label>
      <button type="button" className="rounded border px-3" disabled={state==='loading'} onClick={()=>setRefresh(v=>v+1)}>Refresh</button>
      <button type="button" className="rounded border px-3" disabled={!records.length||state==='loading'}
        onClick={()=>downloadAdminReportCsv('nmmart-received-batches.csv',cols,records.map(values))}>Export loaded rows CSV</button>
      <button type="button" className="rounded border px-3" disabled={!records.length||state!=='ready'}
        onClick={()=>downloadAdminReportCsv(`nmmart-batch-count-sheet-${today}.csv`,batchCountSheetColumns,records.map(batchCountSheetRow))}>Download physical count sheet</button>
    </div>
    {state==='ready'&&reviewingReceipts&&<p className="text-sm text-slate-700">
      Loaded {coverage.total} purchase lines{more?' (more available)':''}. Batch and expiry recorded: {coverage.documented}.
      {' '}Missing batch: {coverage.missingBatch}. Missing expiry: {coverage.missingExpiry}. The same line can be missing both; not every item needs an expiry date.
    </p>}
    {state==='loading'&&<p role="status">Loading saved batches…</p>}
    {state==='error'&&<p role="alert">Could not load saved batches. Refresh to try again.</p>}
    {state==='ready'&&!records.length&&<p>{reviewingReceipts?'No saved purchase lines in this recording period.':'No saved batches have an expiry in this period.'}</p>}
    {records.length>0&&<div className="overflow-x-auto"><table className="w-full text-left text-sm">
      <thead><tr>{cols.map(name=><th key={name} className="p-2">{name}</th>)}</tr></thead>
      <tbody>{records.map(row=><tr key={row.id} className="border-t">{values(row).map((value,i)=><td key={i} className="p-2">{value??'—'}</td>)}</tr>)}</tbody>
    </table></div>}
    {more&&<button type="button" className="rounded border p-2" disabled={state==='loading'} onClick={()=>void load(records.at(-1)?.id)}>Load more</button>}
  </section>;
}

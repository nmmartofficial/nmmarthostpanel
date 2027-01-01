import React, {useEffect,useMemo,useState} from 'react';
import {dayKey,shiftDay} from '../../../utils/reporting';
import {downloadAdminReportCsv} from '../../../utils/adminReportCsv';
import {canViewCounterLedger,ledgerWindow,loadCounterLedger,paymentTenderLabel} from '../counterSalesLedger';
import CounterStockAudit from './CounterStockAudit';
import CounterCostReport from './CounterCostReport';
import CounterTaxReport from './CounterTaxReport';
import CounterOperationsReport from './CounterOperationsReport';
import {canViewCosts} from '../counterCostReport';

const money=n=>n==null?'Unavailable':(n/100).toLocaleString('en-IN',{style:'currency',currency:'INR'});
const button='rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-bold disabled:opacity-50';
const views=[['bills','Bill-wise'],['hours','Hour-wise'],['days','Day-wise'],['months','Month / year'],['items','Item-wise'],['brand','Brand-wise'],['category','Category-wise'],['subcategory','Subcategory-wise'],['hsn','HSN / GST'],['tax','Tax breakdown'],['payments','Payment-wise'],['discounts','Discounts'],['offers','Offer / coupon evidence'],['returns','Returns / pending refunds'],['reconcile','Bill reconciliation'],['stock','Stock audit'],['cost','Gross profit']];
const groupViews = ['brand','category','subcategory'];
const productHeaders = ['Product','Saved barcode','Bills','Quantity','Saved line amount'];
const productRows = items => items.map(r=>[r.name,r.barcodeConflict?'Multiple saved values':r.barcode||'Unavailable',
  r.bills,r.incomplete?'Review required':r.quantity,r.incomplete?'Unavailable':money(r.total)]);
const dateTime=value=>new Date(value).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'});

function downloadJson(name,data) {
  const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
  const a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
}

export default function CounterLedgerReport({db,currentUser}) {
  const today=dayKey(new Date());
  const [from,setFrom]=useState(today.slice(0,7)+'-01');
  const [to,setTo]=useState(today);
  const [view,setView]=useState('bills');
  const [search,setSearch]=useState('');
  const [groupFilter,setGroupFilter]=useState(null);
  const [paymentView,setPaymentView]=useState('tenders');
  const [refresh,setRefresh]=useState(0);
  const [result,setResult]=useState(null);
  const [selected,setSelected]=useState(null);
  const [limit,setLimit]=useState(100);
  const [exportError,setExportError]=useState('');
  const allowed=canViewCounterLedger(currentUser);
  const key=JSON.stringify([currentUser?.tenant_id,currentUser?.company_code,currentUser?.id,from,to,refresh,allowed]);
  const active=result?.key===key?result:null;
  const valid=Boolean(ledgerWindow(from,to));
  useEffect(()=>{
    if (!allowed || !valid || ['stock','cost','tax','returns'].includes(view)) return;
    let cancelled=false;
    loadCounterLedger(db,currentUser,from,to,()=>cancelled).then(
      data=>{if(!cancelled)setResult({key,data});},
      ()=>{if(!cancelled)setResult({key,error:'Report could not be loaded. Check access and refresh.'});}
    );
    return ()=>{cancelled=true;};
  },[db,currentUser,from,to,key,allowed,valid,view]);
  const data=active?.data;
  const groups=groupViews.includes(view)?data?.catalogGroups?.[view]:null;
  const selectedGroup=groups && groupFilter?.key===key && groupFilter?.view===view
    ? groups.find(row=>row.id===groupFilter.id):null;
  const table=useMemo(()=>{
    if (!data) return {headers:[],rows:[]};
    if (view==='bills') return {headers:['Bill','Date (IST)','Payment','Total','Discount','GST'],
      rows:data.bills.map(b=>[b.number,dateTime(b.createdAt),b.payment,money(b.total),money(b.discount),money(b.gst)])};
    if (view==='hsn') return {headers:['HSN','GST %','Quantity','Taxable','GST','Line total','Coverage'],
      rows:data.hsn.map(r=>[r.hsn||'Unavailable',r.rate??'Unavailable',r.quantity,
        r.incomplete?'Review required':money(r.taxable),r.incomplete?'Review required':money(r.gst),
        r.incomplete?'Review required':money(r.total),r.incomplete?'Incomplete':'Saved snapshots'])};
    if (view==='items') return {headers:productHeaders,rows:productRows(data.items)};
    if (groupViews.includes(view)) {
      if(selectedGroup) return {headers:productHeaders,rows:productRows(selectedGroup.products)};
      return {headers:['Current '+view,'Bills','Products','Quantity','Saved line amount'],
        rows:(groups||[]).map(r=>[r.name,r.bills,r.products.length,r.incomplete?'Review required':r.quantity,
          r.incomplete?'Unavailable':money(r.total)])};
    }
    if (view==='payments') {
      if (paymentView==='modes') return {headers:['Bill payment mode','Bills counted once','Billed amount'],
        rows:data.paymentModes.map(r=>[paymentTenderLabel(r.key),r.bills,r.incomplete?'Unverified':money(r.total)])};
      if (paymentView==='splits') return {
        headers:['Bill','Date (IST)','Cash','UPI','Card','Wallet','Return Store Credit','Udhaar','Billed amount'],
        rows:data.bills.filter(b=>b.paymentEvidence.mode==='Split').map(b=>[b.number,dateTime(b.createdAt),
          ...['cash','upi','card','wallet','return_credit','Customer udhaar'].map(key=>money(b.paymentEvidence.parts[key]??0)),
          money(b.total)])};
      return {headers:['Tender / receivable','Bills using tender','Saved amount'],
        rows:data.payments.map(r=>[paymentTenderLabel(r.key),r.bills,r.incomplete?'Unverified':money(r.total)])};
    }
    if (view==='discounts') return {headers:['Bill','Date (IST)','Discount'],
      rows:data.bills.filter(b=>b.discount==null || b.discount>0).map(b=>[b.number,b.day,money(b.discount)])};
    if (view==='reconcile') return {headers:['Bill','Date (IST)','Status','Total difference','GST difference','Discount difference'],
      rows:data.bills.map(b=>[b.number,b.day,b.reconciliation.status,money(b.reconciliation.checks.total),
        money(b.reconciliation.checks.gst),money(b.reconciliation.checks.discount)])};
    if (view==='hours' || view==='days') {
      const groups=new Map();
      for (const b of data.bills) {
        const period=view==='days'?b.day:b.day+' '+new Intl.DateTimeFormat('en-GB',{
          timeZone:'Asia/Kolkata',hour:'2-digit',hourCycle:'h23'}).format(new Date(b.createdAt))+':00';
        const row=groups.get(period)||{bills:0,total:0,incomplete:false};
        row.bills++;if(b.total==null)row.incomplete=true;else row.total+=b.total;
        groups.set(period,row);
      }
      return {headers:['Period (IST)','Bills','Billed total'],rows:[...groups].sort(([a],[b])=>b.localeCompare(a))
        .map(([period,r])=>[period,r.bills,r.incomplete?'Unavailable':money(r.total)])};
    }
    const years=new Map();
    for (const r of data.months) {
      const year=r.key.slice(0,4), y=years.get(year)||{bills:0,total:0,incomplete:false};
      y.bills+=r.bills;y.total+=r.total;y.incomplete ||= r.incomplete;years.set(year,y);
    }
    return {headers:['Period','Bills','Billed total'],rows:[
      ...[...years].map(([y,r])=>[y+' · year',r.bills,r.incomplete?'Unavailable':money(r.total)]),
      ...data.months.map(r=>[r.key,r.bills,r.incomplete?'Unavailable':money(r.total)])]};
  },[data,view,groups,selectedGroup,paymentView]);
  const filtered=table.rows.map((row,index)=>({row,index})).filter(({row})=>
    row.some(cell=>String(cell).toLowerCase().includes(search.trim().toLowerCase())));
  const exportFile=async format=>{
    setExportError('');
    try {
      const rows=filtered.map(r=>r.row), name='touch-sale-'+view+(view==='payments'?'-'+paymentView:'')+(selectedGroup?'-products-'+selectedGroup.id:'')+'-'+from+'-'+to;
      if(format==='csv') downloadAdminReportCsv(name+'.csv',table.headers,rows);
      if(format==='json') downloadJson(name+'.json',{from,to,zone:'Asia/Kolkata',view,
        ...(view==='payments'?{breakdown:paymentView}:{}),columns:table.headers,rows:view==='bills'?filtered.map(r=>data.bills[r.index]):rows});
      if(format==='xlsx') {
        const XLSX=await import('xlsx');
        const book=XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([table.headers,...rows]),'Report');
        XLSX.writeFile(book,name+'.xlsx');
      }
      if(format==='pdf') {
        const [{jsPDF},{default:autoTable}]=await Promise.all([import('jspdf'),import('jspdf-autotable')]);
        const doc=new jsPDF({orientation:'landscape'});
        doc.text('NM Mart - '+view+' - '+from+' to '+to,14,14);
        autoTable(doc,{head:[table.headers],body:rows.map(r=>r.map(v=>String(v).replaceAll('₹','INR '))),startY:20});
        doc.save(name+'.pdf');
      }
    } catch {setExportError('Export failed. Please try again.');}
  };
  if (!allowed) return <p role="alert">Manager access required.</p>;
  return <section className="space-y-4 rounded-xl border bg-white p-4">
    <style>{'@media print { body * { visibility:hidden !important } #counter-ledger-print, #counter-ledger-print * { visibility:visible !important } #counter-ledger-print { position:absolute; top:0; left:0; width:100% } }'}</style>
    <h2 className="text-xl font-black">Counter sales ledger</h2>
    <p className="text-sm text-slate-600">Saved counter bills including customer udhaar · India time. HSN and GST use saved bill-line snapshots. Returns and refunds are reported separately in Daily Closing. Split payments use reconciled saved tenders. Unmatched receipts remain unverified.</p>
    <div className="flex flex-wrap items-end gap-3">
      <label className="text-sm font-bold">From<input type="date" value={from} onChange={e=>{setFrom(e.target.value);setSelected(null);}} className={'block '+button}/></label>
      <label className="text-sm font-bold">To<input type="date" value={to} onChange={e=>{setTo(e.target.value);setSelected(null);}} className={'block '+button}/></label>
      <button className={button} onClick={()=>{setFrom(today);setTo(today);setSelected(null);}}>Today</button>
      <button className={button} onClick={()=>{setFrom(today.slice(0,7)+'-01');setTo(today);setSelected(null);}}>This month</button>
      <button className={button} onClick={()=>setRefresh(n=>n+1)}>Refresh</button>
    </div>
    <div className="flex flex-wrap gap-2">{views.filter(([id])=>id!=='cost'||canViewCosts(currentUser)).map(([id,label])=><button key={id} className={button+(id===view?' bg-blue-100':'')}
      aria-pressed={id===view} onClick={()=>{setView(id);setGroupFilter(null);setSearch('');setSelected(null);setLimit(100);}}>{label}</button>)}</div>
    {!valid && <p role="alert">Choose valid dates within 366 days.</p>}
    {valid&&view==='stock'&&<CounterStockAudit key={JSON.stringify([currentUser.tenant_id,currentUser.company_code,currentUser.id,from,to,refresh])} user={currentUser} from={from} to={to} refresh={refresh}/>}
    {valid&&view==='cost'&&canViewCosts(currentUser)&&<CounterCostReport key={JSON.stringify([currentUser.tenant_id,currentUser.company_code,currentUser.id])} db={db} user={currentUser} from={from} to={to} refresh={refresh}/>}
    {valid&&view==='tax'&&<CounterTaxReport key={JSON.stringify([currentUser.tenant_id,currentUser.company_code,currentUser.id,from,to,refresh])} db={db} user={currentUser} from={from} to={to} refresh={refresh}/>}
    {valid && !['stock','cost','tax','returns'].includes(view) && !active && <p role="status">Loading ledger…</p>}
    {!['stock','cost','tax','returns'].includes(view)&&active?.error && <p role="alert">{active.error}</p>}
    {valid&&view==='returns'&&<CounterOperationsReport db={db} user={currentUser} type="returns" from={from} to={to} refresh={refresh}/>}
    {valid&&view==='offers'&&data&&<CounterOperationsReport db={db} user={currentUser} type="offers" bills={data.bills} from={from} to={to} refresh={refresh}/>}
    {!['stock','cost','tax','returns','offers'].includes(view)&&data && <>
      <p className="font-bold">{data.bills.length} saved counter bills · Total {data.bills.some(b=>b.total==null)?'Unavailable':money(data.bills.reduce((n,b)=>n+b.total,0))}</p>
      {view==='reconcile' && <p className="text-sm text-slate-600">Differences compare saved bill totals, GST and discounts with saved lines. Incomplete records need review. This report makes no corrections.</p>}
      {groupViews.includes(view) && <p role="status" className="text-sm text-slate-600">
        {data.catalogGroups?'Groups use current Product Master classifications. Historical classifications may differ.':'Product Master classifications could not be loaded. Refresh or check access.'}
      </p>}
      {groups?.length>0&&<label className="block text-sm font-bold">Products in {view}
        <select aria-label={'Products in '+view} className={button+' ml-2'} value={selectedGroup?.id??''}
          onChange={e=>{setGroupFilter(e.target.value?{id:e.target.value,view,key}:null);setSearch('');setLimit(100);}}>
          <option value="">All groups</option>
          {groups.map(g=><option key={g.id} value={g.id}>{g.name}</option>)}
        </select>
      </label>}
      {(view==='items'||groupViews.includes(view))&&<p className="text-sm text-slate-600">Amounts use saved bill lines, before accepted returns. Missing amounts or quantities are marked for review.</p>}
      {view==='payments'&&<>
        <div className="flex flex-wrap gap-2" aria-label="Payment report breakdown">
          {[['tenders','Tender totals'],['modes','Bill payment modes'],['splits','Split bill details']].map(([value,label])=>
            <button key={value} type="button" className={button+(paymentView===value?' bg-blue-100':'')} aria-pressed={paymentView===value}
              onClick={()=>{setPaymentView(value);setSearch('');setLimit(100);}}>{label}</button>)}
        </div>
        <p className="text-sm text-slate-600">Tender totals allocate each split across its saved payment methods. Bill payment modes count every bill once. Cash excludes change; Udhaar is the amount booked, not money received. UPI and Card amounts are recorded, not bank-verified.</p>
      </>}
      <input aria-label="Search report" placeholder="Search report" className={button} value={search} onChange={e=>{setSearch(e.target.value);setLimit(100);}}/>
      <div className="flex flex-wrap gap-2">{['csv','xlsx','pdf','json'].map(f=><button key={f} className={button} disabled={!filtered.length} onClick={()=>exportFile(f)}>Export {f.toUpperCase()}</button>)}
        <button className={button} onClick={()=>window.print()}>Print</button></div>
      {exportError && <p role="alert">{exportError}</p>}
      <div id="counter-ledger-print">
        <h3 className="mb-2 font-bold">{views.find(v=>v[0]===view)?.[1]}{selectedGroup?' · '+selectedGroup.name+' products':''}{view==='payments'?' · '+paymentView:''} · {from} to {to}</h3>
        <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr>{table.headers.map(h=><th scope="col" key={h} className="border-b p-2 text-left">{h}</th>)}</tr></thead>
          <tbody>{filtered.map(({row,index},i)=><tr key={index} className={'border-b '+(i>=limit?'hidden print:table-row':'')}>
            {row.map((cell,j)=><td key={j} className="p-2">{j===0 && view==='bills'?
              <button className="font-bold text-blue-800 underline" onClick={()=>setSelected(data.bills[index])}>{cell}</button>:cell}</td>)}
          </tr>)}</tbody></table></div>
        {!filtered.length && <p>No matching records.</p>}
        {selected && view==='bills' && <div className="mt-4 rounded border p-3">
          <h4 className="font-bold">Bill {selected.number}</h4>
          <button className={button+' my-2 print:hidden'} onClick={()=>setSelected(null)}>Close details</button>
          {!selected.lines.length && <p>Saved item details unavailable.</p>}
          {selected.lines.map(l=><p key={l.id}>{l.name} · Qty {l.quantity??'—'} · HSN {l.hsn||'Unavailable'} · GST {money(l.gst)} · {money(l.total)}</p>)}
        </div>}
      </div>
      {filtered.length>limit && <button className={button} onClick={()=>setLimit(n=>n+100)}>Show more</button>}
    </>}
  </section>;
}

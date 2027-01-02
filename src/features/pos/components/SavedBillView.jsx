import './savedBillView.css';
import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { Copy, RefreshCw } from 'lucide-react';
import { supabase } from '../../../supabase';
import { usePOS } from '../../../context';
import { dayKey } from '../../../utils/reporting';
import { printSavedThermalInvoice, printSavedSaleSlip } from '../../../components/printSavedThermalInvoice';
import { readSavedBill,readSavedBills,safeBillViewError } from '../savedBills';
import { readFilteredSavedBillPage } from '../savedBillFilters.js';
import CounterDialog from './CounterDialog';
import CounterReturn from './CounterReturn';
import ReceiptPrintActions from '../../../components/ReceiptPrintActions';
import { matchesSavedPrintReceipt } from '../../../utils/pos/receiptPrintPolicy.js';
const ThermalReceipt = lazy(() => import('../../../components/ThermalReceipt'));
const dt=new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'});
const dateOnly=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',day:'2-digit',month:'2-digit',year:'numeric'});
const money = n => n == null || !Number.isFinite(Number(n))?'—':Number(n).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
const qty = n => n == null || !Number.isFinite(Number(n))?'—':Number(n).toLocaleString('en-IN',{maximumFractionDigits:3});
const btn='inline-flex min-h-10 items-center justify-center gap-2 rounded border border-slate-300 bg-white px-3 py-1.5 text-sm font-bold hover:bg-blue-50 disabled:opacity-45';
export default function SavedBillView({onClose,saleEntry=false,inline=false,onReport}) {
  const { currentUser,appConfig }=usePOS();
  const today=dayKey(new Date());
  const [filters,setFilters]=useState({from:today,to:today,search:'',number:'',party:'',cash:'',bank:''});
  const [query,setQuery]=useState({...filters,run:0});
  const [bills,setBills]=useState([]);
  const [selected,setSelected]=useState(null);
  const [invoice,setInvoice]=useState(null);
  const [loading,setLoading]=useState(true);
  const [detailLoading,setDetailLoading]=useState(false);
  const [hasMore,setHasMore]=useState(false);
  const [cursor,setCursor]=useState(null);
  const [preview,setPreview]=useState(false);
  const [returning,setReturning]=useState(false);
  const [actionDialog,setActionDialog]=useState(null);
  const [error,setError]=useState('');
  const [detailError,setDetailError]=useState('');
  const [notice,setNotice]=useState('');
  const [browserBusy,setBrowserBusy]=useState(false);
  const browserPrint=useRef(false);
  const request=useRef(0),detail=useRef(0);
  const tenant=currentUser?.tenant_id, company=currentUser?.company_code,staff=currentUser?.id;
  const scoped={tenant_id:tenant,company_code:company,id:staff};
  const validDates=Boolean(filters.from && filters.to && filters.from<=filters.to);
  const refresh = event => {
    event?.preventDefault();
    if(!validDates){setError('Choose a valid date range.');return;}
    setQuery(current=>({...filters,run:current.run+1}));
  };
  const choose = async row => {
    const token=++detail.current;
    setSelected(row.id);setInvoice(null);setDetailError('');setDetailLoading(true);setPreview(false);setNotice('');
    try {
      const saved=await readSavedBill(supabase,scoped,row.id);
      if(token===detail.current)setInvoice(saved);
    } catch (failure) {
      if(token===detail.current)setDetailError(safeBillViewError(failure));
    } finally {
      if(token===detail.current)setDetailLoading(false);
    }
  };
  useEffect(()=>{
    const token=++request.current;
    ++detail.current;
    setBills([]);setHasMore(false);setCursor(null);setSelected(null);setInvoice(null);setDetailLoading(false);setDetailError('');setError('');setPreview(false);setNotice('');setLoading(true);
    const scope={tenant_id:tenant,company_code:company,id:staff};
    readFilteredSavedBillPage(page=>readSavedBills(supabase,scope,page),query,{isCurrent:()=>token===request.current}).then(
      data=>{if(token===request.current){setBills(data.bills);setHasMore(data.hasMore);setCursor(data.cursor);setLoading(false);}},
      failure=>{if(token===request.current){setError(safeBillViewError(failure));setHasMore(false);setLoading(false);}}
    );
    return ()=>{++request.current;++detail.current;};
  },[query,tenant,company,staff]);
  const more = async () => {
    if(loading || !hasMore || cursor==null)return;
    const token=++request.current;
    setLoading(true);setError('');
    try {
      const data=await readFilteredSavedBillPage(page=>readSavedBills(supabase,scoped,page),query,{before:cursor,isCurrent:()=>token===request.current});
      if(token===request.current){setBills(list=>[...list,...data.bills]);setHasMore(data.hasMore);setCursor(data.cursor);}
    } catch(failure){if(token===request.current)setError(safeBillViewError(failure));}
    finally{if(token===request.current)setLoading(false);}
  };
  const copy=async()=>{
    if(!invoice)return;
    try{await navigator.clipboard.writeText(invoice.order_number);setNotice('Bill number copied.');}
    catch{setNotice('Could not copy. You can select the bill number in the table.');}
  };
  const print=async(kind)=>{
    if(!invoice||browserPrint.current)return;
    browserPrint.current=true;setBrowserBusy(true);
    try{
      if(kind) await printSavedSaleSlip(invoice,kind);
      else await printSavedThermalInvoice(invoice,appConfig);
      setNotice(kind ? 'Saved bill slip opened. No new order was created.' : 'Print preview opened. No new bill was created.');
    }catch(err){setNotice(err?.message||'Could not open the print dialog.');}
    finally{browserPrint.current=false;setBrowserBusy(false);}
  };

  if (returning && invoice) return <CounterReturn bill={invoice} user={currentUser} purpose={returning} onClose={()=>setReturning(false)} />;
  const canReturn = ['admin','super_admin','manager'].includes(String(currentUser?.role||'').toLowerCase());
  const blockedReturn = ['cancelled','canceled','void','voided','returned'].includes(String(invoice?.order_status||'').toLowerCase());
  const activeBill=invoice?.id != null && String(invoice.id)===String(selected) && !detailLoading;
  const printable=activeBill && matchesSavedPrintReceipt(invoice,selected);
  const inlineButton=(label,onClick,disabled=false,title)=> <button type="button" className={btn} disabled={disabled} title={title} onClick={onClick}>{label}</button>;
  const unavailableAction=(label,reason)=>inlineButton(label,()=>setActionDialog({title:label,message:reason}));
  const bottomActions=inline && <div className="sale-view-actions" aria-label="Bill actions">
    {unavailableAction('E-Invoice','GST e-invoicing is not connected to these counter bills. Printing a bill does not create an e-invoice.')}
    {inlineButton('Edit',()=>setActionDialog({title:'Edit bill'}),!canReturn||!activeBill||blockedReturn)}
    {inlineButton('Copy',()=>void copy(),!activeBill,'Copy selected bill number')}
    {inlineButton('Print',()=>setActionDialog({title:'Print receipt'}),!printable)}
    {inlineButton('Report',onReport,!onReport)}
    {inlineButton('KOT',()=>void print('kot'),!activeBill||browserBusy||blockedReturn,'Open a kitchen ticket from saved items; no prices or customer details')}
    {unavailableAction('Delivered','Saved counter bills are not delivery orders. Update delivery status in Orders.')}
    {inlineButton('Order Print',()=>void print('order'),!activeBill||browserBusy,'Open an order slip from the saved bill')}
    {unavailableAction('Feedback','Customer feedback is not recorded on these counter bills.')}
    {inlineButton('Delete',()=>setActionDialog({title:'Cancel saved bill'}),!canReturn||!activeBill||blockedReturn,'Start an audited cancellation; never delete the original bill')}
    {inlineButton('Exit',onClose)}
  </div>;
  const actions = <div className="flex flex-wrap gap-1.5" aria-label="Bill actions">
    {canReturn && [['correction',inline ? 'Edit' : 'Correct bill'],['return','Return items'],['exchange','Exchange items']].map(([purpose,label])=>
      <button key={purpose} type="button" disabled={!invoice || blockedReturn}
        title={purpose==='exchange'?'Exchange requires a customer on the original bill':purpose==='correction'?'Open the audited bill correction flow':undefined}
        className={btn} onClick={()=>setReturning(purpose)}>{label}</button>)}
    <button type="button" disabled={!invoice} className={btn} onClick={()=>void copy()}><Copy size={15}/> Copy bill no.</button>
    <button type="button" disabled={!invoice} className={btn} onClick={()=>setPreview(value=>!value)}>{preview?'Hide preview':'Preview receipt'}</button>
    <ReceiptPrintActions key={selected||'no-invoice'}
      currentUser={currentUser} counter appConfig={appConfig}
      invoice={matchesSavedPrintReceipt(invoice,selected) ? invoice : null}
      disabled={detailLoading} browserBusy={browserBusy} onBrowserPrint={()=>void print()}
      buttonClass={btn+' !border-blue-800 !bg-blue-800 !text-white'} browserButtonClass={btn} />
  </div>;
  const view = <div data-pos-sale-view={inline ? '' : undefined} className={inline ? 'sale-view' : 'space-y-3 p-3 sm:p-4'}>
      {inline && <h2 className="sale-view-title">Sale View</h2>}
      <form onSubmit={refresh} className={inline ? 'sale-view-filters' : 'flex flex-wrap items-end gap-2 rounded-lg border bg-slate-50 p-3'}>
        {inline && <>
          <label>Bill No. <input value={filters.number} maxLength={80} onChange={e=>setFilters({...filters,number:e.target.value})}/></label>
          <label>Mob &amp; Name <input value={filters.search} maxLength={80} onChange={e=>setFilters({...filters,search:e.target.value})}/></label>
        </>}
        <label className="text-xs font-bold">From (IST)<input className="block min-h-10 rounded border bg-white px-2" type="date" value={filters.from}
          onChange={e=>setFilters({...filters,from:e.target.value})} required /></label>
        <label className="text-xs font-bold">To (IST)<input className="block min-h-10 rounded border bg-white px-2" type="date" value={filters.to}
          onChange={e=>setFilters({...filters,to:e.target.value})} required /></label>
        {!inline && <label className="min-w-[12rem] flex-1 text-xs font-bold">Bill no., name or mobile<input className="block min-h-10 w-full rounded border bg-white px-2" value={filters.search} maxLength={80}
          onChange={e=>setFilters({...filters,search:e.target.value})} placeholder="Search saved counter bills" /></label>}
        <button className={btn} type="submit"><RefreshCw size={15}/> Search / Refresh</button>
        {inline && <div className="sale-view-extra-filters">
          <label>Party <input value={filters.party} maxLength={80} placeholder="All parties" onChange={e=>setFilters({...filters,party:e.target.value})}/></label>
          <label>Cash <select value={filters.cash} onChange={e=>setFilters({...filters,cash:e.target.value})}>
            <option value="">All</option><option value="yes">Cash received</option><option value="no">No cash</option>
          </select></label>
          <label>Bank <select value={filters.bank} onChange={e=>setFilters({...filters,bank:e.target.value})}>
            <option value="">All</option><option value="any">UPI or Card</option><option value="upi">UPI</option>
            <option value="card">Card</option><option value="none">No UPI or Card</option>
          </select></label>
          <label>F.ST. <select disabled title="F.ST. is not mapped to a saved bill field"><option>All</option></select></label>
        </div>}
      </form>
      {error && <p role="alert" className="rounded bg-red-50 p-2 text-sm font-bold text-red-800">{error}</p>}
      <div className={inline ? "sale-view-grid sale-view-bills" : "max-h-[32dvh] min-h-28 overflow-auto rounded-lg border"}>
        <table className="w-full min-w-[780px] border-collapse text-left text-xs">
          <caption className="sr-only">Saved counter bills</caption>
          <thead className="sticky top-0 bg-blue-950 text-white"><tr>{(inline ? ['Bill No.','Bill Date','Name','Mobile','Cash Amt','UPI Amt','Card Amt','Store Credit','Wallet','Bill Amt','Status'] : ['Bill No.','Date / time (IST)','Customer','Mobile','Cash','UPI','Card','Store credit','Wallet','Bill Amt','Status']).map(x=><th key={x} scope="col" className="whitespace-nowrap p-2">{x}</th>)}</tr></thead>
          <tbody>{bills.map(row=><tr key={row.id} onClick={()=>void choose(row)} className={selected===row.id?'cursor-pointer border-b bg-blue-100':'cursor-pointer border-b hover:bg-blue-50'}>
            <td className="px-2"><button type="button" aria-pressed={selected===row.id} className="min-h-10 whitespace-nowrap px-1 font-black text-blue-900" onClick={e=>{e.stopPropagation();void choose(row);}}>{row.order_number}</button></td>
            <td className="whitespace-nowrap p-2">{(inline ? dateOnly : dt).format(new Date(row.created_at))}</td><td className="p-2">{row.customer_name||'Walk-in'}</td>
            <td className="p-2">{row.customer_mobile||'—'}</td><td className="p-2 tabular-nums">{money(row.tenders?.cash)}</td><td className="p-2 tabular-nums">{money(row.tenders?.upi)}</td>
            <td className="p-2 tabular-nums">{money(row.tenders?.card)}</td><td className="p-2 tabular-nums">{money(row.tenders?.return_credit)}</td><td className="p-2 tabular-nums">{money(row.tenders?.wallet)}</td><td className="p-2 font-black tabular-nums">{money(row.total_amount)}</td><td className="p-2">{row.payment_status==='credit'?'Udhaar':row.order_status||row.payment_status}</td>
          </tr>)}</tbody>
        </table>
        {loading && <p role="status" className="p-3 text-sm">Loading saved bills…</p>}
        {!loading && !error && !bills.length && <p className="p-3 text-sm text-slate-600">{hasMore ? 'No matching bills scanned yet. Select More bills to keep searching.' : 'No matching saved counter bills.'}</p>}
        {hasMore && <button type="button" className={btn+' m-2'} disabled={loading} onClick={()=>void more()}>More bills</button>}
      </div>

      <section aria-label="Selected bill details" className={inline ? "sale-view-details" : "rounded-lg border"}>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-slate-50 p-2">
          <div><h3 className="text-sm font-black text-blue-950">Bill details{invoice ? ' · '+invoice.order_number : ''}</h3>
            {!inline && !selected && <p className="text-xs text-slate-600">Select a saved bill to see its items and reprint it.</p>}</div>
          {!inline && actions}
        </div>
        {notice && <p role="status" className="p-2 text-xs text-slate-700">{notice}</p>}
        {detailLoading && <p role="status" className="p-3 text-sm">Loading saved lines…</p>}
        {detailError && <p role="alert" className="p-3 text-sm font-semibold text-red-800">{detailError}</p>}
        {(invoice || inline) && <div className={inline ? "sale-view-grid sale-view-line-grid" : "max-h-[27dvh] overflow-auto"}><table className="w-full min-w-[720px] border-collapse text-left text-xs">
          <thead className="sticky top-0 bg-blue-50"><tr>{(inline ? ['Sr No.','Item','Item Code','Qty','Rate','GST %','GST Amt','Cess %','Cess Amt','Amount'] : ['#','Item','Barcode','Qty','MRP','Rate','Discount','GST %','GST Amt','Amount']).map(x=><th key={x} scope="col" className="whitespace-nowrap p-2">{x}</th>)}</tr></thead>
          <tbody>{invoice?.items.map((item,i)=><tr key={item.id} className="border-b">
            <td className="p-2">{i+1}</td><td className="p-2 font-bold">{item.name}</td><td className="p-2">{item.pos_barcode||'—'}</td><td className="p-2">{qty(item.quantity)}</td>
            {!inline && <td className="p-2">{money(item.pos_mrp)}</td>}<td className="p-2">{money(item.rate)}</td>{!inline && <td className="p-2">{money(item.discount_amount)}</td>}
            <td className="p-2">{qty(item.gst_percent)}</td><td className="p-2">{money(item.gst_amount)}</td>{inline && <><td className="p-2">{qty(item.cess_percent)}</td><td className="p-2">{money(item.cess_amount)}</td></>}<td className="p-2 font-black">{money(item.total)}</td>
          </tr>)}</tbody></table></div>}
        {!inline && preview && invoice && <Suspense fallback={<p className="p-3">Loading preview…</p>}>
          <div className={inline ? "sale-view-preview" : "flex justify-center bg-slate-100 p-3"}><ThermalReceipt orderData={invoice} appConfig={appConfig} printable={false} /></div>
        </Suspense>}
      </section>
      {bottomActions}
      {inline && actionDialog && <CounterDialog title={actionDialog.title} onClose={()=>setActionDialog(null)} wide={actionDialog.title==='Print receipt'}>
        <div className="space-y-3 p-4">
          {actionDialog.message && <p>{actionDialog.message}</p>}
          {actionDialog.title==='Edit bill' && activeBill && canReturn && !blockedReturn && <div className="flex flex-wrap gap-2">
            {[['correction','Correct bill'],['return','Return items'],['exchange','Exchange items']].map(([purpose,label])=>
              <React.Fragment key={purpose}>{inlineButton(label,()=>{setActionDialog(null);setReturning(purpose);})}</React.Fragment>)}
          </div>}
          {actionDialog.title==='Cancel saved bill' && activeBill && canReturn && !blockedReturn && <>
            <p>The original invoice stays in the records. Continue only to review a full reversal for bill {invoice.order_number}.</p>
            {inlineButton('Review cancellation',()=>{setActionDialog(null);setReturning('correction');})}
          </>}
          {actionDialog.title==='Print receipt' && printable && <>
            <div className="flex flex-wrap gap-2"><ReceiptPrintActions currentUser={currentUser} counter appConfig={appConfig} invoice={invoice}
              browserBusy={browserBusy} onBrowserPrint={()=>void print()} buttonClass={btn} />
              {inlineButton(preview?'Hide preview':'Preview receipt',()=>setPreview(value=>!value))}
            </div>
            {notice && <p role="status">{notice}</p>}
            {preview && <Suspense fallback={<p>Loading receipt…</p>}>
              <div className="sale-view-preview"><ThermalReceipt orderData={invoice} appConfig={appConfig} printable={false}/></div>
            </Suspense>}
          </>}
        </div>
      </CounterDialog>}
    </div>;
  return inline ? view : <CounterDialog title={saleEntry ? "Sale Entry · Customer Bills" : "Bill View · Touch Sale"} wide fullscreen={saleEntry} closeLabel={saleEntry ? "Back to Touch Sale" : "Close"} onClose={onClose}>{view}</CounterDialog>;
}

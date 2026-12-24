import React, {useCallback,useEffect,useRef,useState} from 'react';
import {createPortal,flushSync} from 'react-dom';
import {supabase} from '../supabase';
import {emptyVoucher,storedVoucherResult,voucherDay,voucherLine,voucherMoney,voucherPayload} from '../utils/walletVoucher';

const btn='min-h-10 rounded-lg border border-slate-300 bg-white px-3 font-bold text-blue-900 disabled:opacity-50';
const primary=btn+' !bg-blue-800 !text-white';
const input='min-h-10 w-full rounded-lg border border-slate-300 bg-white px-2 text-sm';
const emptyLine={user_id:'',amount:'',remarks:''};

function VoucherPrint({receipt}) {
  return createPortal(<div id="nm-wallet-voucher-print">
    <style>{`@media screen { #nm-wallet-voucher-print{display:none} }
    @media print { @page{size:auto;margin:12mm}
      body > :not(#nm-wallet-voucher-print){display:none!important}
      #nm-wallet-voucher-print{display:block!important;color:#111;background:white;font:12pt Arial,sans-serif}
      #nm-wallet-voucher-print table{width:100%;border-collapse:collapse;table-layout:fixed}
      #nm-wallet-voucher-print td,#nm-wallet-voucher-print th{padding:6px;text-align:left;border-bottom:1px solid #555;overflow-wrap:anywhere}
      #nm-wallet-voucher-print tr{break-inside:avoid} #nm-wallet-voucher-print thead{display:table-header-group} }`}</style>
    <h1>{receipt.store || 'NM Mart'} · Wallet {receipt.type} Voucher</h1>
    <p><strong>{receipt.number}</strong> · Date {receipt.date} · Recorded as {receipt.account}</p>
    <p>Posted {new Date(receipt.posted_at).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})} IST. Wallet record only; does not transfer money.</p>
    <table><thead><tr><th>Customer</th><th>Amount</th><th>Remarks</th></tr></thead>
      <tbody>{receipt.lines.map((row,i)=><tr key={i}><td>{row.name}</td><td>{voucherMoney(row.amount)}</td><td>{row.remarks || '—'}</td></tr>)}</tbody></table>
    <p><strong>Total: {voucherMoney(receipt.total)}</strong></p>
  </div>,document.body);
}

export default function TransactionView({users=[],currentUser,setActiveTab,isAllowed}) {
  const tenant=currentUser?.tenant_id;
  const company=currentUser?.company_code;
  const allowed=currentUser?.role==='super_admin' && Boolean(tenant && company && currentUser?.id);
  const key='nm.wallet-voucher.pending.'+JSON.stringify([tenant,company,currentUser?.id]);
  const [pending,setPending]=useState(null);
  const [ready,setReady]=useState(false);
  const [open,setOpen]=useState(false);
  const [form,setForm]=useState(emptyVoucher);
  const [line,setLine]=useState(emptyLine);
  const [receipt,setReceipt]=useState(null);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const [busy,setBusy]=useState(false);
  const [filters,setFilters]=useState(()=>({from:voucherDay().slice(0,7)+'-01',to:voucherDay()}));
  const [history,setHistory]=useState([]);
  const [more,setMore]=useState(false);
  const [historyError,setHistoryError]=useState('');
  const [loading,setLoading]=useState(false);
  const historyId=useRef(0);
  const operation=useRef(false);
  const mounted=useRef(false);
  useEffect(()=>{mounted.current=true;return ()=>{mounted.current=false;};},[]);

  useEffect(()=>{
    setReady(false);
    try {
      const value=sessionStorage.getItem(key);
      if(value && !/^[\da-f-]{36}$/i.test(value)) throw new Error('Invalid previous voucher reference.');
      setPending(value);
      setReady(true);
    } catch {setError('Voucher recovery storage is unavailable. No transactions can be sent.');}
  },[key]);

  const loadHistory=useCallback(async(page=null)=>{
    if(!allowed)return;
    const id=++historyId.current;
    setLoading(true);setHistoryError('');
    if(!page){setHistory([]);setMore(false);}
    try {
      const {data,error:failure}=await supabase.rpc('admin_wallet_voucher_history',{
        p_tenant:tenant,p_company:company,p_from:filters.from,p_to:filters.to,
        p_before_date:page?.date ?? null,p_before_id:page?.id ?? null});
      if(id!==historyId.current)return;
      if(failure || !Array.isArray(data)) throw new Error('Could not load voucher history.');
      setHistory(rows=>page?[...rows,...data.slice(0,50)]:data.slice(0,50));setMore(data.length>50);
    } catch {if(id===historyId.current)setHistoryError('Could not load voucher history. Check the date range and refresh.');}
    finally {if(id===historyId.current)setLoading(false);}
  },[allowed,tenant,company,filters]);
  useEffect(()=>{void loadHistory();return ()=>{historyId.current++;};},[loadHistory]);

  function add() {
    setError('');
    try {
      if(form.lines.length>=50) throw new Error('Maximum 50 entries per voucher.');
      const customer=users.find(u=>String(u.id)===line.user_id && u.is_active!==false);
      const row=voucherLine(customer,line.amount,line.remarks);
      setForm(data=>({...data,lines:[...data.lines,row]}));
      setLine(emptyLine);
    } catch (e) {setError(e.message);}
  }

  function showPrint(saved,auto=false) {
    // Separate print render from submission; this action never re-saves a voucher.
    if (!auto) {setReceipt(saved);return;}
    // Commit the exact saved receipt to the print DOM before opening the browser dialog.
    flushSync(()=>setReceipt(saved));
    try {window.print();} catch {setError('Could not open the print dialog. This voucher is already saved.');}
  }

  async function submit(action,wantPrint=false) {
    if(!allowed || !ready || operation.current)return;
    operation.current=true;setBusy(true);setError('');setNotice('');
    let request=pending;
    let sent=false;
    try {
      let payload=null;
      if(action==='save') {
        if(pending) throw new Error('Resolve the previous voucher first.');
        if(line.user_id || line.amount || line.remarks.trim()) throw new Error('Add or clear the unfinished line first.');
        payload=voucherPayload(form);
        request=crypto.randomUUID();
        sessionStorage.setItem(key,request);
        setPending(request);
      }
      if(!request)return;
      sent=true;
      const {data,error:failure}=await supabase.rpc('admin_wallet_voucher',{
        p_tenant:tenant,p_company:company,p_request:request,p_action:action,p_payload:payload});
      if(!mounted.current)return;
      if(failure) throw new Error('Unconfirmed response');
      const result=storedVoucherResult(data,request);
      if(result.status==='mismatch' || result.status==='not_found'){
        setError('No confirmed voucher yet. Check again or close this request before making a new one.');
        return;
      }
      if(result.status==='saved'){
        setOpen(false);setForm(emptyVoucher());setLine(emptyLine);
        showPrint(result.receipt,wantPrint);
        setNotice('Voucher '+result.receipt.number+' saved.');
        void loadHistory();
      } else if(result.status==='rejected'){
        setError(result.reason || 'Voucher rejected. No entries posted.');
      } else {
        setNotice('Previous request closed. It cannot post later.');
      }
      sessionStorage.removeItem(key);setPending(null);
    } catch(e){
      setError(sent?'Result not confirmed. Check the previous voucher before trying a new one.':e.message);
    } finally{operation.current=false;setBusy(false);}
  }

  if(!allowed) return <section className="rounded-xl bg-white p-5">Wallet vouchers require an active store Super Admin.</section>;
  const patch=change=>setForm(data=>({...data,...change}));
  return <section className="space-y-4 rounded-xl bg-white p-4 text-slate-800">
    <header className="flex flex-wrap items-center justify-between gap-2">
      <div><h1 className="text-xl font-black">Transaction · Wallet vouchers</h1>
        <p className="text-sm">Receipt credits a customer wallet. Payment debits it. Cash / Bank records the method only; no money is transferred.</p></div>
      {!open && <button type="button" className={primary} disabled={!ready||Boolean(pending)||busy} onClick={()=>{setReceipt(null);setOpen(true);setError('');setNotice('');}}>New voucher</button>}
    </header>
    {error&&<p role="alert" className="rounded bg-red-50 p-2 text-red-800">{error}</p>}
    {notice&&<p role="status" className="rounded bg-blue-50 p-2">{notice}</p>}
    {pending&&<div className="flex flex-wrap items-center gap-2 rounded bg-amber-50 p-2">
      <strong>Previous voucher needs confirmation.</strong>
      <button type="button" className={btn} disabled={busy} onClick={()=>void submit('check')}>Check previous voucher</button>
      <button type="button" className={btn} disabled={busy} onClick={()=>{
        if(window.confirm('Close this request if it has not saved? A saved voucher will not be reversed.'))void submit('close');
      }}>Close if unsaved</button>
    </div>}
    {open?<fieldset disabled={busy||Boolean(pending)} className="space-y-3 disabled:opacity-70">
      <div className="grid gap-2 md:grid-cols-3">
        <label>Type<select className={input} value={form.type} onChange={e=>patch({type:e.target.value})}><option>Receipt</option><option>Payment</option></select></label>
        <label>Voucher date<input className={input} type="date" min="2000-01-01" max={voucherDay()} value={form.date} onChange={e=>patch({date:e.target.value})}/></label>
        <label>Method<select className={input} value={form.account} onChange={e=>patch({account:e.target.value})}><option value="">Select method</option><option>Cash</option><option>Bank</option></select></label>
      </div>
      <div className="grid gap-2 md:grid-cols-[2fr_1fr_2fr_auto_auto] md:items-end">
        <label>Customer<select className={input} value={line.user_id} onChange={e=>setLine({...line,user_id:e.target.value})}><option value="">Select customer</option>
          {users.filter(u=>u.is_active!==false).map(u=><option key={u.id} value={u.id}>{u.name||u.mobile||'Customer #'+u.id}</option>)}</select></label>
        <label>Amount<input className={input} inputMode="decimal" value={line.amount} onChange={e=>setLine({...line,amount:e.target.value})}/></label>
        <label>Remarks<input className={input} maxLength={150} value={line.remarks} onChange={e=>setLine({...line,remarks:e.target.value})}/></label>
        <button type="button" className={btn} onClick={add}>Add line</button>
        <button type="button" className={btn} onClick={()=>setLine(emptyLine)}>Clear line</button>
      </div>
      <ul className="divide-y rounded border px-2">
        {form.lines.map((row,i)=><li key={i} className="flex flex-wrap items-center gap-3 py-1"><strong>{row.name}</strong>
          <span>{voucherMoney(row.amount)}</span><span className="grow break-all">{row.remarks}</span>
          <button type="button" className={btn} onClick={()=>patch({lines:form.lines.filter((_,j)=>i!==j)})}>Remove</button></li>)}
      </ul>
      <p><strong>{form.lines.length} entries · {voucherMoney(form.lines.reduce((n,l)=>n+Math.round(Number(l.amount)*100),0)/100)}</strong></p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={primary} onClick={()=>void submit('save',true)}>Save &amp; Print</button>
        <button type="button" className={btn} onClick={()=>void submit('save')}>Save</button>
        <button type="button" className={btn} onClick={()=>{
          if(form.lines.length && !window.confirm('Discard this unsaved voucher?'))return;
          setForm(emptyVoucher());setLine(emptyLine);setOpen(false);setError('');
        }}>Cancel</button>
      </div>
    </fieldset>:<>
      <div className="flex flex-wrap items-end gap-2">
        <label>From<input className={input} type="date" value={filters.from} onChange={e=>setFilters({...filters,from:e.target.value})}/></label>
        <label>To<input className={input} type="date" value={filters.to} onChange={e=>setFilters({...filters,to:e.target.value})}/></label>
        <button type="button" className={btn} disabled={loading} onClick={()=>void loadHistory()}>Refresh</button>
      </div>
      {historyError&&<p role="alert" className="text-red-800">{historyError}</p>}
      <div className="overflow-x-auto"><table className="w-full text-left text-sm">
        <thead><tr>{['Voucher','Date','Type','Method','Total','Print'].map(label=><th className="p-2" key={label}>{label}</th>)}</tr></thead>
        <tbody>{history.map(v=><tr key={v.id} className="border-t">
          {[v.number,v.date,v.type,v.account,voucherMoney(v.total)].map((value,i)=><td className="p-2" key={i}>{value}</td>)}
          <td><button type="button" className={btn} onClick={()=>showPrint(v,true)}>Print voucher</button></td>
        </tr>)}</tbody></table></div>
      {!history.length&&!historyError&&<p>{loading?'Loading…':'No saved vouchers for these dates.'}</p>}
      {more&&<button type="button" className={btn} disabled={loading} onClick={()=>void loadHistory(history.at(-1))}>Load more</button>}
      <div className="flex flex-wrap items-center gap-2 text-sm text-slate-600"><p>This history lists vouchers saved through the new form. Earlier wallet movements are in Wallet Master.</p>
      {isAllowed?.('WalletMaster')&&<button type="button" className={btn} onClick={()=>setActiveTab?.('WalletMaster')}>Open Wallet Master</button>}</div>
    </>}
    {receipt&&<VoucherPrint receipt={receipt}/>}
    {receipt&&<button type="button" className={btn} onClick={()=>showPrint(receipt,true)}>Print {receipt.number}</button>}
  </section>;
}

import React,{useEffect,useRef,useState} from 'react';
import {canViewCounterLedger} from '../counterSalesLedger';
import {CreditRecoveryPanel} from './CounterOperationsReport';

const btn='rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-bold disabled:opacity-50';
const money=v=>Number(v).toLocaleString('en-IN',{style:'currency',currency:'INR'});
const messages={
  CREDIT_LIMIT_BELOW_BALANCE:'Limit cannot be below the outstanding balance.',
  CREDIT_PAYMENT_EXCEEDS_BALANCE:'Payment exceeds the outstanding balance.',
  CREDIT_ACCOUNT_NOT_FOUND:'Set a credit limit for this customer first.',
  CREDIT_CUSTOMER_NOT_FOUND:'Customer does not belong to this store or is inactive.',
  CREDIT_INVALID_REQUEST:'Check the amount and reason.',
  CREDIT_INVALID_PAYMENT:'Enter a valid payment and a reference for UPI or card.',
  CREDIT_NOT_AUTHORIZED:'Manager access required.'
};
export default function CustomerCreditLedger(props) {
  const {currentUser}=props;
  return <ScopedCreditLedger key={JSON.stringify([currentUser?.tenant_id,currentUser?.company_code,currentUser?.id])} {...props}/>;
}
function ScopedCreditLedger({db,currentUser}) {
  const scope={p_tenant_id:currentUser?.tenant_id,p_company_code:currentUser?.company_code};
  const storageKey='nm-credit-pending:'+JSON.stringify([scope.p_tenant_id,scope.p_company_code,currentUser?.id]);
  const [accounts,setAccounts]=useState(null),[history,setHistory]=useState([]),[selected,setSelected]=useState('');
  const [form,setForm]=useState({customer:'',amount:'',kind:'limit_set',method:'cash',reference:'',reason:''});
  const [error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false);
  const [pending,setPending]=useState(()=>{try{return JSON.parse(sessionStorage.getItem(storageKey)||'null');}catch{return null;}});
  const [version,setVersion]=useState(0);
  const [receipt,setReceipt]=useState(null);
  const [showRecovery,setShowRecovery]=useState(false);
  const [moreBusy,setMoreBusy]=useState(false);
  const [hasMore,setHasMore]=useState(false);
  const inFlight=useRef(false);
  const selectedRef=useRef(selected);
  selectedRef.current=selected;
  const allowed=canViewCounterLedger(currentUser);
  useEffect(()=>{
    if(!allowed)return;
    let cancelled=false;
    db.rpc('pos_credit_accounts',scope).then(({data,error:failure})=>{
      if(cancelled)return;
      if(failure || !Array.isArray(data)){setAccounts(null);setError('Credit ledger is not available. The reviewed database setup may be pending.');}
      else setAccounts(data);
    });
    return ()=>{cancelled=true;};
  },[db,allowed,scope.p_tenant_id,scope.p_company_code,version]); // scope values identify the store
  useEffect(()=>{
    setHistory([]);setHasMore(false);
    if(!allowed || !selected)return;
    let cancelled=false;
    db.rpc('pos_credit_history',{...scope,p_customer_id:selected,p_before:null}).then(({data,error:failure})=>{
      if(cancelled)return;
      if(failure || !Array.isArray(data))setError('Could not load credit history.');
      else {setHistory(data);setHasMore(data.length===100);}
    });
    return ()=>{cancelled=true;};
  },[db,allowed,selected,scope.p_tenant_id,scope.p_company_code,version]);
  const change=(key,value)=>setForm(f=>({...f,[key]:value}));
  const submit=async retry=>{
    if(inFlight.current || !allowed || !accounts)return;
    let request=pending;
    if(!retry) {
      if(pending)return;
      if(!/^[1-9]\d*$/.test(form.customer) || !/^\d+(\.\d{1,2})?$/.test(form.amount)
        || !form.reason.trim() || (form.kind==='repayment' && (Number(form.amount)<=0 ||
        (form.method!=='cash' && !form.reference.trim())))) {setError('Enter a valid customer, amount and reason.');return;}
      if(!window.confirm(form.kind==='repayment'?'Record this payment only after receiving it?':'Save this customer credit limit?'))return;
      request={p_request_id:crypto.randomUUID(),p_customer_id:form.customer,p_kind:form.kind,
        p_amount:form.amount,p_method:form.kind==='repayment'?form.method:null,
        p_reference:form.kind==='repayment'?form.reference||null:null,p_reason:form.reason.trim()};
      try{sessionStorage.setItem(storageKey,JSON.stringify(request));}catch{setError('Cannot safely save the request for retry.');return;}
      setPending(request);
    }
    if(!request)return;
    inFlight.current=true;setBusy(true);setError('');setNotice('');
    try{
      const {error:failure}=await db.rpc('pos_credit_manage',{...scope,...request});
      if(failure) {
        if(messages[failure.message]) {
          sessionStorage.removeItem(storageKey);setPending(null);setError(messages[failure.message]);
        } else setError('Result unconfirmed. Retry the same request to avoid a duplicate.');
        return;
      }
      sessionStorage.removeItem(storageKey);setPending(null);setSelected(request.p_customer_id);
      setReceipt(null);setNotice('Credit ledger updated.');setForm(f=>({...f,amount:'',reference:'',reason:''}));setVersion(n=>n+1);
    }catch{setError('Result unconfirmed. Retry the same request to avoid a duplicate.');}
    finally{inFlight.current=false;setBusy(false);}
  };
  const loadMore=async()=>{
    if(moreBusy||!selected||!history.length)return;
    const customer=selected, before=history.at(-1).id;
    setMoreBusy(true);
    try{
      const {data,error:failure}=await db.rpc('pos_credit_history',{...scope,p_customer_id:customer,p_before:before});
      if(failure||!Array.isArray(data))throw new Error('History unavailable');
      if(selectedRef.current===customer){
        setHasMore(data.length===100);
        setHistory(current=>{
          const ids=new Set(current.map(e=>String(e.id)));
          return [...current,...data.filter(e=>!ids.has(String(e.id)))];
        });
      }
    }catch{if(selectedRef.current===customer)setError('Could not load earlier credit history.');}
    finally{setMoreBusy(false);}
  };
  if(!allowed)return <p role="alert">Manager access required.</p>;
  return <section className="space-y-4 rounded-xl border bg-white p-4">
    <h2 className="text-xl font-black">Customer credit ledger</h2>
    <p className="text-sm text-slate-600">Udhaar balances are separate from wallets and return credit. Repayments are recorded collections, not new sales.</p>
    {error && <p role="alert" className="text-red-700">{error}</p>}
    {notice && <p role="status" className="text-green-700">{notice}</p>}
    {accounts && <>
      {pending?<button className={btn} disabled={busy} onClick={()=>submit(true)}>Retry unconfirmed request</button>:
      <div className="flex flex-wrap items-end gap-3">
        <label>Customer ID<input className={'block '+btn} value={form.customer} onChange={e=>change('customer',e.target.value)}/></label>
        <label>Action<select className={'block '+btn} value={form.kind} onChange={e=>change('kind',e.target.value)}>
          <option value="limit_set">Set credit limit</option><option value="repayment">Record repayment</option></select></label>
        <label>Amount<input className={'block '+btn} value={form.amount} onChange={e=>change('amount',e.target.value)}/></label>
        {form.kind==='repayment' && <><label>Method<select className={'block '+btn} value={form.method} onChange={e=>change('method',e.target.value)}>
          {['cash','upi','card'].map(m=><option key={m} value={m}>{m.toUpperCase()}</option>)}</select></label>
          <label>Reference<input className={'block '+btn} value={form.reference} onChange={e=>change('reference',e.target.value)}/></label></>}
        <label>Reason<input className={'block '+btn} value={form.reason} onChange={e=>change('reason',e.target.value)}/></label>
        <button className={btn} disabled={busy} onClick={()=>submit(false)}>Confirm</button>
      </div>}
      <div className="space-y-2">{accounts.map(a=><button key={a.customer_id} className={btn+' block w-full text-left'} onClick={()=>{
        setSelected(String(a.customer_id));setForm(f=>({...f,customer:String(a.customer_id)}));setReceipt(null);
      }}>
        {a.name} · ID {a.customer_id} · Limit {money(a.credit_limit)} · Outstanding {money(a.outstanding)}
      </button>)}{!accounts.length && <p>No credit accounts yet.</p>}</div>
      {selected && <>
        <button type="button" className={btn} aria-pressed={showRecovery} onClick={()=>setShowRecovery(v=>!v)}>{showRecovery?'Hide recovery report':'Credit recovery report'}</button>
        {showRecovery&&<CreditRecoveryPanel key={selected} db={db} user={currentUser} customer={selected} refresh={version}/>}
      </>}
      {selected && <div><h3 className="font-bold">Recent history · Customer {selected}</h3>
        {history.map(e=><div key={e.id} className="flex flex-wrap items-center gap-2 border-b py-2">
          <span>{new Date(e.created_at).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})} · {e.kind} · {money(e.amount)} · Balance {money(e.balance_after)} · {e.reason}</span>
          {e.kind==='repayment' && <button type="button" className={btn} onClick={()=>setReceipt({
            ...e,customer:selected,name:accounts.find(a=>String(a.customer_id)===selected)?.name
          })}>Payment receipt</button>}
        </div>)}
        {hasMore && <button type="button" disabled={moreBusy} className={btn} onClick={loadMore}>
          {moreBusy?'Loading…':'Load earlier history'}</button>}
      </div>}
      {receipt && <section className="space-y-3 rounded-lg border p-4">
        <style>{'@media print { body * { visibility:hidden !important } #credit-payment-receipt, #credit-payment-receipt * { visibility:visible !important } #credit-payment-receipt { position:absolute; top:0; left:0; width:100% } }'}</style>
        <div id="credit-payment-receipt" className="space-y-1">
          <h3 className="text-lg font-black">Credit collection receipt</h3>
          <p>Store {scope.p_company_code} · Receipt #{receipt.id}</p>
          <p>{new Date(receipt.created_at).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})} IST</p>
          <p>Customer {receipt.name || receipt.customer} · ID {receipt.customer}</p>
          <p>Recorded collection {money(receipt.amount)} · {String(receipt.method||'').toUpperCase()}</p>
          {receipt.reference && <p>Reference {receipt.reference}</p>}
          <p>Outstanding after collection {money(receipt.balance_after)}</p>
          <p className="text-sm">Collection record only. Digital transfers require independent confirmation.</p>
        </div>
        <button type="button" className={btn} onClick={()=>window.print()}>Print receipt</button>
        <button type="button" className={btn} onClick={()=>setReceipt(null)}>Close</button>
      </section>}
    </>}
  </section>;
}

import React, { useEffect, useRef, useState } from 'react';
import { supabase } from '../../../supabase';
import CounterDialog from './CounterDialog';
const money=n=>Number(n).toLocaleString('en-IN',{style:'currency',currency:'INR'});
const btn='min-h-10 rounded border px-3 py-2 font-semibold disabled:opacity-50';
const messages={
  POS_REFUND_ALREADY_RESOLVED:'Already settled. Refresh to see the final record.',
  POS_REFUND_CLAIMED:'Another manager is handling this refund. Do not pay it again.',
  POS_REFUND_OPEN_SHIFT_REQUIRED:'Open your cashier shift before handling a cash refund.',
  POS_SHIFT_NOT_OPEN_OR_NOT_OWNED:'The original refund shift is no longer open. Reconcile the cash before taking any further action.',
  POS_SHIFT_CASH_OUT_EXCEEDS_EXPECTED_CASH:'The shift has insufficient recorded cash. Do not record a second payout.',
  POS_REFUND_REFERENCE_REQUIRED:'Enter the actual refund reference (4–80 characters).',
  POS_REFUND_REFERENCE_ALREADY_USED:'This payment reference has already been recorded.',
  POS_REFUND_CREDIT_CUSTOMER_REQUIRED:'Only bills with a saved customer can receive store credit.',
  POS_REFUND_RELEASE_BEFORE_CREDIT:'Release the claim only after verifying no payout was made.',
  POS_REFUND_CLAIM_REQUIRED:'Claim the refund before handling payment.'
};
const tabs=[['pending','Pending'],['refunded','Refunded'],['credited','Store credit']];
export default function CounterRefundQueue({user,onClose,db=supabase}) {
  const [status,setStatus]=useState('pending'),[rows,setRows]=useState([]),[hasMore,setHasMore]=useState(false);
  const [choice,setChoice]=useState(null),[ref,setRef]=useState(''),[attest,setAttest]=useState(false);
  const [version,setVersion]=useState(0),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false);
  const [error,setError]=useState(''),[notice,setNotice]=useState('');
  const locked=useRef(false), generation=useRef(0);
  const tenant=user.tenant_id, company=user.company_code;
  const list=async before=>{
    const {data,error}=await db.rpc('pos_refunds_list',{p_tenant_id:tenant,p_company_code:company,p_status:status,p_before:before});
    if(error)throw error;
    if(!Array.isArray(data))throw new Error('Invalid refund list.');
    return data;
  };
  useEffect(()=>{
    const seq=++generation.current;
    setLoading(true);setRows([]);setHasMore(false);
    Promise.resolve().then(()=>list(null)).then(data=>{
      if(seq!==generation.current)return;
      setRows(data.slice(0,50));setHasMore(data.length>50);setLoading(false);
    },()=>{if(seq===generation.current){setError('Could not load refund records.');setLoading(false);}});
    return ()=>{generation.current++;};
    // Scope, tab and refresh changes invalidate in-flight list requests.
  },[tenant,company,status,version,db]);
  const refresh=()=>{setError('');setVersion(n=>n+1);};
  const choose=(row,verb)=>{setChoice({row,verb});setRef('');setAttest(false);setError('');setNotice('');};
  const more=async()=>{
    if(loading || !rows.length)return;
    const seq=generation.current;
    setLoading(true);
    try{
      const data=await list(rows.at(-1).id);
      if(seq===generation.current){setRows(prev=>[...prev,...data.slice(0,50)]);setHasMore(data.length>50);}
    }catch{if(seq===generation.current)setError('Could not load more refunds.');}
    finally{if(seq===generation.current)setLoading(false);}
  };
  const resolve=async()=>{
    if(!choice || locked.current || (choice.verb!=='claim' && !attest))return;
    locked.current=true;setBusy(true);setError('');
    try{
      const scope={p_tenant_id:tenant,p_company_code:company,p_refund_id:choice.row.id};
      const {data,error:failure}=await db.rpc(choice.verb==='wallet'?'pos_wallet_refund':'pos_refund_resolve',
        choice.verb==='wallet'?scope:{...scope,p_action:choice.verb,p_reference:choice.verb==='confirm' && choice.row.method!=='cash'?ref.trim():null});
      if(failure)throw failure;
      const expected={claim:'claimed',release:'pending',confirm:'refunded',credit:'credited',wallet:'refunded'}[choice.verb];
      if(data?.status!==expected || data.id!==choice.row.id)throw new Error('Settlement was not confirmed.');
      setNotice(expected==='claimed'?'Assigned to you. Verify the amount and refund externally once.'
        : choice.verb==='wallet'?'Amount returned to the customer wallet.'
        : expected==='refunded'?'Refund recorded. No payment was sent by the panel.'
        : expected==='credited'?'Store credit issued. Share the code only with this customer.'
        : 'Claim released. No payment was sent.');
      setChoice(null);
      if(expected==='credited')setStatus('credited');
      else if(expected==='refunded')setStatus('refunded');
      setVersion(n=>n+1);
    }catch(failure){
      setError(messages[failure?.message] || 'Could not confirm this action. Retry the same record or refresh. Do not pay again.');
    }finally{locked.current=false;setBusy(false);}
  };
  return <CounterDialog wide title="Touch Sale · Refunds & Store Credit" onClose={()=>{if(!locked.current)onClose();}}>
    <div className="space-y-3 p-4">
      <p className="text-sm">Claim before handling a payout. This panel records refunds; it does not transfer money.</p>
      <nav aria-label="Refund status" className="flex flex-wrap gap-2">
        {tabs.map(([i,label])=><button key={i} type="button" className={btn+(status===i?' bg-blue-100':'')} aria-pressed={status===i} disabled={busy}
          onClick={()=>{setChoice(null);setStatus(i);setError('');setNotice('');}}>{label}</button>)}
        <button type="button" disabled={busy} className={btn} onClick={refresh}>Refresh</button>
      </nav>
      {error&&<p role="alert" className="rounded bg-red-50 p-3 text-red-800">{error}</p>}
      {notice&&<p role="status" className="rounded bg-green-50 p-3 text-green-900">{notice}</p>}
      {choice&&<section aria-label="Confirm action" className="space-y-3 rounded border border-blue-300 bg-blue-50 p-3">
        <h3 className="font-black">Bill {choice.row.bill_no} · {money(choice.row.amount)} · {choice.row.method.toUpperCase()}</h3>
        {choice.verb==='confirm'&&choice.row.method!=='cash'&&<label className="block">Actual refund reference <input className="min-h-10 rounded border px-2" value={ref} maxLength={80} onChange={e=>setRef(e.target.value)} /></label>}
        {choice.verb!=='claim'&&<label className="flex items-center gap-2">
          <input type="checkbox" checked={attest} disabled={busy} onChange={e=>setAttest(e.target.checked)} />
          {choice.verb==='wallet'?'Return this amount to the original customer wallet once.'
            :choice.verb==='confirm'?'I already refunded this amount once, outside the panel.'
            :choice.verb==='credit'?'Customer chose store credit. No cash, UPI or card refund was given.'
            :'I verified no payout was made. Release the claim.'}
        </label>}
        <div className="flex gap-2">
          <button className={btn+' bg-blue-900 text-white'} type="button" disabled={busy||(choice.verb!=='claim'&&!attest)||
            (choice.verb==='confirm'&&choice.row.method!=='cash'&&ref.trim().length<4)} onClick={resolve}>{busy?'Saving…':'Confirm'}</button>
          <button className={btn} type="button" disabled={busy} onClick={()=>setChoice(null)}>Cancel</button>
        </div>
      </section>}
      <div className="overflow-auto"><table className="w-full min-w-[40rem] text-left text-sm">
        <thead><tr>{['Bill','Return','Amount','Method','Status / Action'].map(h=><th key={h} scope="col" className="p-2">{h}</th>)}</tr></thead>
        <tbody>{rows.map(r=><tr key={r.id} className="border-t">
          <td className="p-2 font-bold">{r.bill_no}</td><td className="p-2">#{r.return_id}</td>
          <td className="p-2">{money(r.amount)}</td><td className="p-2 uppercase">{r.method}</td>
          <td className="space-x-1 p-2">{status==='pending'?(r.claimed_by_me?<><button type="button" disabled={busy} className={btn} onClick={()=>choose(r,r.method==='wallet'?'wallet':'confirm')}>{r.method==='wallet'?'Return to wallet':'Mark as refunded'}</button>
            <button type="button" disabled={busy} className={btn} onClick={()=>choose(r,'release')}>Release claim</button></>
            :r.claimed?'Claimed by another manager':<><button type="button" disabled={busy} className={btn} onClick={()=>choose(r,'claim')}>Claim refund</button>
            {r.credit_eligible&&<button type="button" disabled={busy} className={btn} onClick={()=>choose(r,'credit')}>Issue store credit</button>}</>):
            status==='credited'?<><code className="select-all">{r.credit_code}</code> · Remaining {money(r.credit_balance)}</>:r.reference||'Cash drawer'}</td>
        </tr>)}</tbody>
      </table></div>
      {loading&&<p role="status">Loading refunds…</p>}
      {!rows.length&&!loading&&<p>No {status} records.</p>}
      {hasMore&&<button type="button" disabled={loading||busy} className={btn} onClick={more}>More refunds</button>}
    </div>
  </CounterDialog>;
}

import React, { useEffect, useRef, useState } from 'react';
import CounterDialog from './CounterDialog';
import { supabase } from '../../../supabase';

const reasons = ['Customer return','Damaged item','Wrong item','Other'];
const errors = {
  POS_RETURN_NOT_AUTHORIZED: 'Only a store manager or admin can accept returns.',
  POS_RETURN_BILL_UNAVAILABLE: 'This counter bill is no longer eligible.',
  POS_RETURN_TENDER_UNSUPPORTED: 'Split payments or bills without verified saved payment details need separate review.',
  POS_RETURN_TOTAL_REVIEW: 'This bill has totals or charges that need manual review. No return was saved.',
  POS_RETURN_TOO_MANY: 'That quantity is no longer available to return. Refresh to see the latest balance.',
  POS_RETURN_LINE_UNAVAILABLE: 'The original bill item is not eligible. Refresh to see the latest balance.',
  POS_RETURN_STOCK_UNAVAILABLE: 'The restock product is unavailable in this store. Mark it non-resalable if appropriate.',
  POS_RETURN_INVALID: 'Check the quantity and stock condition.',
  POS_RETURN_REQUEST_CONFLICT: 'The saved request does not match. Review the bill history before continuing.'
};
const style = 'min-h-11 rounded-lg border border-slate-300 px-3 font-bold disabled:opacity-50';
const refundLabels={pending:'Refund pending',refunded:'Refund recorded',credited:'Store credit issued',not_required:'No refund required'};
const rupees = amount => Number(amount).toLocaleString('en-IN',{style:'currency',currency:'INR'});

export default function CounterReturn({ bill, user, onClose, db = supabase }) {
  const [details,setDetails]=useState(null), [reason,setReason]=useState(reasons[0]), [draft,setDraft]=useState({});
  const [request,setRequest]=useState(null), [result,setResult]=useState(null), [error,setError]=useState('');
  const [loading,setLoading]=useState(true), [busy,setBusy]=useState(false), [refresh,setRefresh]=useState(0);
  const lock=useRef(false);
  const tenant=user.tenant_id, company=user.company_code, actor=user.id, billId=bill.id;
  const storageKey=JSON.stringify(['nm.pos.return.v1',tenant,company,actor,billId]);
  useEffect(()=>{
    let live=true;
    try { setRequest(JSON.parse(sessionStorage.getItem(storageKey) || 'null')); }
    catch { setError('Return recovery is unavailable in this tab. No request was sent.'); }
    Promise.resolve().then(()=>db.rpc('pos_counter_return_details',{p_tenant_id:tenant,p_company_code:company,p_order_id:billId}))
      .then(({data,error:failure})=>{
        if(!live)return;
        if(failure || !Array.isArray(data?.lines) || !Array.isArray(data?.history)) {
          setError(errors[failure?.message] || 'Could not load the original bill return details.');setDetails(null);
        } else { setDetails(data); }
        setLoading(false);
      },()=>{if(live){setLoading(false);setError('Could not load the original bill return details.');}});
    return ()=>{live=false;};
  },[tenant,company,billId,refresh,storageKey,db]);
  const update = (id,fields) => setDraft(d=>({...d,[id]:{...d[id],...fields}}));
  const reload=()=>{setLoading(true);setError('');setRefresh(n=>n+1);};
  const save=async event=>{
    event.preventDefault();
    if(lock.current || (!details?.method && !request) || result) return;
    let operation=request;
    if(!operation) {
      const lines=details.lines.filter(i=>draft[i.id]?.qty?.trim()).map(i=>({
        id:i.id,qty:draft[i.id].qty.trim(),restock:reason!=='Damaged item' && draft[i.id]?.restock===true
      }));
      if (!lines.length || lines.some(l=>!/^\d{1,9}(\.\d{1,3})?$/.test(l.qty) || Number(l.qty)<=0 ||
        Number(l.qty)>Number(details.lines.find(i=>i.id===l.id)?.remaining))) {
        setError('Enter a quantity up to the remaining quantity (maximum 3 decimals).');return;
      }
      if(!window.confirm('Save this return and add only the marked resalable items back to stock? No money will be sent.'))return;
      try {
        operation={key:crypto.randomUUID(),lines,reason};
        sessionStorage.setItem(storageKey,JSON.stringify(operation));
      } catch {setError('Could not store a safe retry reference. No request was sent.');return;}
      setRequest(operation);
    }
    lock.current=true;setBusy(true);setError('');
    try {
      const {data,error:failure}=await db.rpc('pos_counter_return_save',{
        p_tenant_id:tenant,p_company_code:company,p_order_id:billId,
        p_lines:operation.lines,p_reason:operation.reason,p_request:operation.key
      });
      if(failure) throw failure;
      if(!/^[1-9]\d*$/.test(data?.id) || data?.amount==null || !refundLabels[data.refund_status]) {
        throw new Error('Return result was not confirmed.');
      }
      setResult(data);
      sessionStorage.removeItem(storageKey);setRequest(null);
    } catch(failure) {
      if (failure?.code==='P0001' && errors[failure.message] && failure.message!=='POS_RETURN_REQUEST_CONFLICT') {
        try {sessionStorage.removeItem(storageKey);setRequest(null);} catch { /* Preserve same request if storage fails. */ }
        setError(errors[failure.message]);
      } else {setError(errors[failure?.message] || 'Save not confirmed. Retry this same request; do not create another return or issue a refund.');}
    } finally {lock.current=false;setBusy(false);}
  };
  return <CounterDialog wide title={'Return items · '+bill.order_number} onClose={()=>{if(!lock.current)onClose();}}>
    <form onSubmit={save} className="space-y-4 p-4">
      {loading && <p role="status">Loading sold and returnable quantities…</p>}
      {error && <p role="alert" className="rounded bg-red-50 p-3 text-red-900">{error}</p>}
      {!loading && !result && !request && <button type="button" className={style} onClick={reload}>Refresh quantities</button>}
      {result && <div role="status" className="rounded bg-green-50 p-4 text-green-950">
        Return #{result.id} saved · {rupees(result.amount)} · {result.refund_status==='pending'
          ? 'Refund pending; no money was sent.' : refundLabels[result.refund_status]}
      </div>}
      {request && !result && <p className="rounded bg-amber-50 p-3">An earlier request may already be saved. Retry the same request to confirm it without repeating the return.</p>}
      {details && !details.method && !request && <p>Split payments or bills without verified saved tenders cannot be returned here yet.</p>}
      {details?.method && !result && !request && <fieldset disabled={loading||busy} className="space-y-3">
        <p>Original payment: <strong className="uppercase">{details.method}</strong>. Saving records the return and any refund due. It does not send money.</p>
        <div className="max-h-80 overflow-auto rounded border"><table className="w-full text-left text-sm">
          <thead><tr>{['Item','Sold','Returned','Remaining','Return qty','Restock'].map(h=><th key={h} scope="col" className="p-2">{h}</th>)}</tr></thead>
          <tbody>{details.lines.map(i=><tr key={i.id} className="border-t">
            <td className="p-2 font-semibold">{i.name}</td><td className="p-2">{i.sold}</td>
            <td className="p-2">{i.returned}</td><td className="p-2">{i.remaining}</td>
            <td className="p-2"><input aria-label={'Return quantity for '+i.name} inputMode="decimal" disabled={!(Number(i.remaining)>0)}
              className="h-11 w-24 rounded border px-2" value={draft[i.id]?.qty||''} onChange={e=>update(i.id,{qty:e.target.value})}/></td>
            <td className="p-2"><label className="flex min-h-11 items-center gap-2"><input type="checkbox"
              checked={reason!=='Damaged item' && draft[i.id]?.restock===true} disabled={!(Number(i.remaining)>0) || reason==='Damaged item'}
              onChange={e=>update(i.id,{restock:e.target.checked})}/> Resalable</label></td>
          </tr>)}</tbody>
        </table></div>
        <label className="flex items-center gap-2">Reason <select value={reason} className={style} onChange={e=>setReason(e.target.value)}>
          {reasons.map(r=><option key={r}>{r}</option>)}</select></label>
      </fieldset>}
      {!result && (request || (details?.method && !loading)) && <button type="submit" disabled={busy}
        className={style+' bg-blue-800 text-white'}>{busy?'Saving…':request?'Retry same return':'Save return'}</button>}
      {!!details?.history.length && <section aria-label="Past returns" className="border-t pt-3">
        <h3 className="font-bold">Existing returns</h3>
        {details.history.map(r=><p key={r.id} className="py-1">#{r.id} · {rupees(r.amount)} · {refundLabels[r.refund_status]||'Check status'}</p>)}
      </section>}
    </form>
  </CounterDialog>;
}

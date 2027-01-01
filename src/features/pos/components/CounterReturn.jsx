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
  POS_RETURN_REQUEST_CONFLICT: 'The saved request does not match. Review the bill history before continuing.',
  POS_ADJUSTMENT_INVALID:'Enter a reason of 4–500 characters.',
  POS_ADJUSTMENT_CONFLICT:'This request conflicts with an existing adjustment. Review the bill history.',
  POS_CORRECTION_REQUIRES_FULL_BILL:'Full correction requires an untouched original bill. Use a regular return for remaining items.',
  POS_EXCHANGE_CUSTOMER_REQUIRED:'Exchange requires an active customer on the original bill.'
  ,POS_DISPOSITION_INVALID:'Select sellable, damaged or discard for each returned item.'
};
const style = 'min-h-11 rounded-lg border border-slate-300 px-3 font-bold disabled:opacity-50';
const refundLabels={pending:'Refund pending',refunded:'Refund recorded',credited:'Store credit issued',not_required:'No refund required'};
const rupees = amount => Number(amount).toLocaleString('en-IN',{style:'currency',currency:'INR'});

export default function CounterReturn({ bill, user, onClose, db = supabase, purpose='return' }) {
  const [details,setDetails]=useState(null), [reason,setReason]=useState(reasons[0]), [draft,setDraft]=useState({});
  const [request,setRequest]=useState(null), [result,setResult]=useState(null), [error,setError]=useState('');
  const [loading,setLoading]=useState(true), [busy,setBusy]=useState(false), [refresh,setRefresh]=useState(0);
  const [explanation,setExplanation]=useState('');
  const [adjustments,setAdjustments]=useState([]);
  const [dispositionsAvailable,setDispositionsAvailable]=useState(null);
  const lock=useRef(false);
  const tenant=user.tenant_id, company=user.company_code, actor=user.id, billId=bill.id;
  const storageKey=JSON.stringify(['nm.pos.return.v1',tenant,company,actor,billId]);
  useEffect(()=>{
    let live=true;
    setDispositionsAvailable(null);
    const day=new Date().toISOString().slice(0,10);
    Promise.resolve().then(()=>db.rpc('pos_counter_stock_audit',{
      p_tenant_id:tenant,p_company_code:company,p_from:day,p_to:day
    })).then(({data,error})=>{if(live)setDispositionsAvailable(!error&&Array.isArray(data));},
      ()=>{if(live)setDispositionsAvailable(false);});
    return ()=>{live=false;};
  },[db,tenant,company]);
  useEffect(()=>{
    let live=true;
    try { setRequest(JSON.parse(sessionStorage.getItem(storageKey) || 'null')); }
    catch { setError('Return recovery is unavailable in this tab. No request was sent.'); }
    Promise.resolve().then(()=>db.rpc('pos_counter_return_details',{p_tenant_id:tenant,p_company_code:company,p_order_id:billId}))
      .then(({data,error:failure})=>{
        if(!live)return;
        if(failure || !Array.isArray(data?.lines) || !Array.isArray(data?.history)) {
          setError(errors[failure?.message] || 'Could not load the original bill return details.');setDetails(null);
        } else {
          setDetails(data);
          if(purpose==='correction')setDraft(Object.fromEntries(data.lines.filter(i=>Number(i.remaining)>0)
            .map(i=>[i.id,{qty:String(i.remaining),restock:false}])));
        }
        setLoading(false);
      },()=>{if(live){setLoading(false);setError('Could not load the original bill return details.');}});
    return ()=>{live=false;};
  },[tenant,company,billId,refresh,storageKey,db,purpose]);
  useEffect(()=>{
    let live=true;
    Promise.resolve().then(()=>db.rpc('pos_counter_adjustment_history',{
      p_tenant_id:tenant,p_company_code:company,p_order_id:billId
    })).then(({data,error:failure})=>{if(live&&!failure&&Array.isArray(data))setAdjustments(data);},()=>{});
    return ()=>{live=false;};
  },[db,tenant,company,billId,refresh,result]);
  const update = (id,fields) => setDraft(d=>({...d,[id]:{...d[id],...fields}}));
  const reload=()=>{setLoading(true);setError('');setRefresh(n=>n+1);};
  const save=async event=>{
    event.preventDefault();
    if(lock.current || (!details?.method && !request) || result) return;
    let operation=request;
    if(!operation) {
      if(purpose!=='return' && (explanation.trim().length<4 || explanation.trim().length>500)) {
        setError('Enter a reason of 4–500 characters.');return;
      }
      const lines=details.lines.filter(i=>draft[i.id]?.qty?.trim()).map(i=>({
        id:i.id,qty:draft[i.id].qty.trim(),restock:reason!=='Damaged item' && draft[i.id]?.restock===true,
        ...(purpose==='return'&&dispositionsAvailable&&{disposition:draft[i.id]?.disposition||''})
      }));
      if(purpose==='return'&&dispositionsAvailable&&lines.some(l=>!['sellable','damaged','discard'].includes(l.disposition) ||
        (reason==='Damaged item'&&l.disposition==='sellable'))){setError('Select a stock disposition for each returned item.');return;}
      if (!lines.length || lines.some(l=>!/^\d{1,9}(\.\d{1,3})?$/.test(l.qty) || Number(l.qty)<=0 ||
        Number(l.qty)>Number(details.lines.find(i=>i.id===l.id)?.remaining))) {
        setError('Enter a quantity up to the remaining quantity (maximum 3 decimals).');return;
      }
      if(!window.confirm('Save this return and add only the marked resalable items back to stock? No money will be sent.'))return;
      try {
        operation={key:crypto.randomUUID(),lines,reason,...(purpose==='return'?(dispositionsAvailable?{dispositionVersion:1}:{}):{purpose,explanation:explanation.trim()})};
        sessionStorage.setItem(storageKey,JSON.stringify(operation));
      } catch {setError('Could not store a safe retry reference. No request was sent.');return;}
      setRequest(operation);
    }
    lock.current=true;setBusy(true);setError('');
    try {
      const args={p_tenant_id:tenant,p_company_code:company,p_order_id:billId,p_lines:operation.lines,p_request:operation.key};
      const {data,error:failure}=await db.rpc(operation.purpose?'pos_counter_adjustment_save':operation.dispositionVersion?'pos_counter_return_disposition_save':'pos_counter_return_save',
        operation.purpose?{...args,p_purpose:operation.purpose,p_explanation:operation.explanation}:{...args,p_reason:operation.reason});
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
  const displayPurpose=request?.purpose||purpose;
  return <CounterDialog wide title={({correction:'Correct bill',exchange:'Exchange items',return:'Return items'}[displayPurpose])+' · '+bill.order_number} onClose={()=>{if(!lock.current)onClose();}}>
    <form onSubmit={save} className="space-y-4 p-4">
      {loading && <p role="status">Loading sold and returnable quantities…</p>}
      {error && <p role="alert" className="rounded bg-red-50 p-3 text-red-900">{error}</p>}
      {!loading && !result && !request && <button type="button" className={style} onClick={reload}>Refresh quantities</button>}
      {result && <div role="status" className="rounded bg-green-50 p-4 text-green-950">
        Return #{result.id} saved · {rupees(result.amount)} · {result.refund_status==='pending'
          ? 'Refund pending; no money was sent.' : refundLabels[result.refund_status]}
        {displayPurpose==='exchange'&&<p>For an exchange, open Refunds &amp; Store Credit, issue credit with customer agreement, then use the code on the replacement bill.</p>}
        {displayPurpose==='correction'&&<p>The original bill is preserved. Review the refund and create a replacement bill if needed. GST credit notes require separate handling.</p>}
      </div>}
      {request && !result && <p className="rounded bg-amber-50 p-3">An earlier request may already be saved. Retry the same request to confirm it without repeating the return.</p>}
      {details && !details.method && !request && <p>Split payments or bills without verified saved tenders cannot be returned here yet.</p>}
      {purpose!=='return'&&!result&&!request&&<p className="rounded bg-amber-50 p-3 text-sm">
        {purpose==='correction'?'This reverses the full eligible bill through a recorded return. The original invoice stays unchanged.'
          :'Select the items being exchanged. Issue store credit in the refund queue with customer agreement, then bill the replacement.'}
      </p>}
      {details?.method && !result && !request && <fieldset disabled={loading||busy} className="space-y-3">
        <p>Original payment: <strong className="uppercase">{details.method}</strong>. Saving records the return and any refund due. It does not send money.</p>
        <div className="max-h-80 overflow-auto rounded border"><table className="w-full text-left text-sm">
          <thead><tr>{['Item','Sold','Returned','Remaining','Return qty',purpose==='return'?'Stock condition':'Restock'].map(h=><th key={h} scope="col" className="p-2">{h}</th>)}</tr></thead>
          <tbody>{details.lines.map(i=><tr key={i.id} className="border-t">
            <td className="p-2 font-semibold">{i.name}</td><td className="p-2">{i.sold}</td>
            <td className="p-2">{i.returned}</td><td className="p-2">{i.remaining}</td>
            <td className="p-2"><input aria-label={'Return quantity for '+i.name} inputMode="decimal" disabled={purpose==='correction'||!(Number(i.remaining)>0)}
              className="h-11 w-24 rounded border px-2" value={draft[i.id]?.qty||''} onChange={e=>update(i.id,{qty:e.target.value})}/></td>
            <td className="p-2">{purpose==='return'&&dispositionsAvailable?<select aria-label={'Stock condition for '+i.name}
              className="min-h-11 rounded border px-2" disabled={!(Number(i.remaining)>0)}
              value={draft[i.id]?.disposition||''} onChange={e=>update(i.id,{disposition:e.target.value})}>
              <option value="">Select condition</option>{reason!=='Damaged item'&&<option value="sellable">Sellable</option>}
              <option value="damaged">Damaged</option><option value="discard">Discard</option>
            </select>:<label className="flex min-h-11 items-center gap-2"><input type="checkbox"
              checked={reason!=='Damaged item' && draft[i.id]?.restock===true} disabled={!(Number(i.remaining)>0) || reason==='Damaged item'}
              onChange={e=>update(i.id,{restock:e.target.checked})}/> Resalable</label>}</td>
          </tr>)}</tbody>
        </table></div>
        {purpose==='return'?<label className="flex items-center gap-2">Reason <select value={reason} className={style} onChange={e=>setReason(e.target.value)}>
          {reasons.map(r=><option key={r}>{r}</option>)}</select></label>:
          <label className="block">Reason for {purpose}<textarea className="mt-1 block w-full rounded border p-2" minLength={4} maxLength={500}
            value={explanation} onChange={e=>setExplanation(e.target.value)} required/></label>}
      </fieldset>}
      {purpose==='return'&&dispositionsAvailable===false&&!request&&<p className="text-sm">Using existing restock controls. Detailed stock dispositions are not enabled yet.</p>}
      {!result && (request || (details?.method && !loading)) && <button type="submit" disabled={busy||(purpose==='return'&&!request&&dispositionsAvailable===null)}
        className={style+' bg-blue-800 text-white'}>{busy?'Saving…':request?'Retry same return':'Save return'}</button>}
      {!!details?.history.length && <section aria-label="Past returns" className="border-t pt-3">
        <h3 className="font-bold">Existing returns</h3>
        {details.history.map(r=><p key={r.id} className="py-1">#{r.id} · {rupees(r.amount)} · {refundLabels[r.refund_status]||'Check status'}</p>)}
      </section>}
      {!!adjustments.length&&<section aria-label="Correction and exchange history" className="space-y-2 border-t pt-3">
        <h3 className="font-bold">Corrections and exchanges</h3>
        {adjustments.map(a=><div key={a.return_id} className="rounded border p-2 text-sm">
          <strong>{a.purpose} · #{a.return_id}</strong><p>{a.explanation}</p>
          <p>Settlement · {refundLabels[a.refund_status]||a.refund_status}</p>
          {a.replacement_bills?.map(b=><p key={b.id}>Replacement bill {b.number} · {rupees(b.amount)} credit used</p>)}
        </div>)}
      </section>}
    </form>
  </CounterDialog>;
}

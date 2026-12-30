import React, {useRef,useState} from 'react';
import {statusOptions} from './orderProtection.js';

const label=value=>value.replaceAll('_',' ');
const finalWarning={
  cancelled:'This cancels the whole order, not just one item.',
  delivered:'This marks the order as delivered.',
  returned:'This marks the whole order as returned.'
};

export default function OrderStatusConfirmation({order,onSave,children}) {
  const saved=order.order_status??order.status??'pending';
  const options=statusOptions(order);
  const [draft,setDraft]=useState(null);
  const [busy,setBusy]=useState(false);
  const [feedback,setFeedback]=useState(null);
  const saving=useRef(false);
  const value=draft?.from===saved&&options.includes(draft.value)?draft.value:saved;
  const hasChange=value!==saved&&options.includes(value);
  const save=async()=>{
    if(saving.current||!hasChange)return;
    saving.current=true;setBusy(true);setFeedback(null);
    try{
      await onSave(order.id,value);
      setDraft(null);
      setFeedback({text:'Status updated to '+label(value)+'.'});
    }catch(error){
      setFeedback({error:true,text:error?.message||'Status was not confirmed. Reopen the order before retrying.'});
    }finally{saving.current=false;setBusy(false);}
  };
  const statusField=<div className="space-y-2">
    <select aria-label="Logistics status" value={value} disabled={busy} onChange={event=>{
      setDraft({from:saved,value:event.target.value});setFeedback(null);
    }} className="w-full bg-white border border-blue-200 rounded-lg px-3 py-2 text-[10px] font-black uppercase tracking-widest text-blue-700">
      {options.map(status=><option key={status} value={status}>{label(status)}</option>)}
    </select>
    {hasChange&&<p className="text-xs text-slate-700">Not saved yet. {finalWarning[value]||'Press OK to update the order.'}</p>}
  </div>;
  const statusOk=<button type="button" onClick={save} disabled={!hasChange||busy}
    className="min-h-10 rounded-xl bg-blue-700 px-4 py-2 text-xs font-bold text-white disabled:cursor-not-allowed disabled:opacity-50">
    {busy?'Updating…':'OK'}
  </button>;
  const statusFeedback=feedback&&<p role={feedback.error?'alert':'status'} className={feedback.error?'basis-full text-right text-xs text-red-800':'basis-full text-right text-xs text-green-800'}>{feedback.text}</p>;
  return children({statusField,statusOk,statusFeedback});
}

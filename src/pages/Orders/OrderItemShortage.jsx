import React, {useRef,useState} from 'react';
import {itemShortageArgs,mergeShortageResult} from './orderItemShortage.js';
const money=value=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'}).format(value);
export default function OrderItemShortage({order,item,supabase,onApplied}) {
 const [open,setOpen]=useState(false),[qty,setQty]=useState('1'),[quote,setQuote]=useState(null);
 const [error,setError]=useState(''),[busy,setBusy]=useState(false);
 const lock=useRef(false);
 const run=async apply=>{
  if(lock.current)return;
  setError('');lock.current=true;setBusy(true);
  try{
   const args=apply?{...quote.args,p_apply:true}:itemShortageArgs(order,item,qty);
   const {data,error}=await supabase.rpc('admin_cancel_order_item',args);
   if(error)throw error;
   if(apply){onApplied(mergeShortageResult(order,data,args));return;}
   if(data?.applied!==false||String(data.id)!==String(order.id)||data.quantity_cancelled!==args.p_qty||
     !Number.isFinite(Number(data.amount_due))||!(Number(data.amount_due)<Number(order.total_amount??order.total)))
     throw new Error('The server did not confirm a revised COD amount.');
   setQuote({args,due:Number(data.amount_due)});
  }catch(e){
   setQuote(null);
   setError(e?.code==='PGRST202'?'Item cancellation is not enabled on this backend yet.':e?.message||'Reopen the order before trying again.');
  }finally{lock.current=false;setBusy(false);}
 };
 if(!open)return <button type="button" className="mt-1 text-xs font-semibold text-red-700 underline" onClick={()=>setOpen(true)}
 aria-label={'Cancel out-of-stock quantity for '+item.product_name}>Cancel out-of-stock qty</button>;
 return <div className="mt-2 space-y-2 rounded-lg border border-red-200 bg-red-50 p-2 text-xs">
 <p>Out of stock. Missing units won’t be added back to stock.</p>
 <label className="flex flex-wrap items-center gap-2">Quantity to cancel
 <input type="number" min="1" max={item.quantity-(order.items.length===1?1:0)} step="1" className="w-20 rounded border bg-white p-1"
 disabled={busy||!!quote} value={qty} onChange={e=>setQty(e.target.value)}/></label>
 {error&&<p role="alert" className="text-red-800">{error}</p>}
 {quote&&<p role="status">COD due: {money(order.total_amount??order.total)} → <strong>{money(quote.due)}</strong>. Other items and the delivery fee stay unchanged.</p>}
 <div className="flex flex-wrap gap-2">
 <button type="button" disabled={busy} className="rounded bg-red-700 px-2 py-1 font-semibold text-white disabled:opacity-50"
 onClick={()=>run(!!quote)}>{busy?'Checking…':quote?'Confirm item cancellation':'Preview new total'}</button>
 <button type="button" disabled={busy} className="underline" onClick={()=>{setOpen(false);setQuote(null);setError('');}}>Close</button>
 </div></div>;
}

import React from 'react';
import {AlertTriangle,RefreshCw,ShieldCheck} from 'lucide-react';
export default function CheckoutRecoveryDialog({pending,busy,message,canRetry,onCheck,onRetry,onAbandon}){
 if(!pending)return null;
 return <div className="fixed inset-0 z-[950] flex items-center justify-center bg-slate-950/70 p-4">
   <section role="dialog" aria-modal="true" aria-labelledby="recovery-title" className="w-full max-w-lg space-y-4 rounded-2xl bg-white p-5 shadow-2xl">
     <div className="flex items-center gap-3"><span className="rounded-xl bg-amber-100 p-3 text-amber-900"><AlertTriangle/></span><div><h2 id="recovery-title" className="text-xl font-black text-slate-900">Check previous bill</h2><p className="text-xs font-semibold text-slate-500">Payment safety · no duplicate submission</p></div></div>
     <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-950">{pending.legacy?'An older checkout is unconfirmed. Check Orders and the payment receipt with a manager before resuming.':pending.storageError?'Checkout reference storage is unavailable. Restore browser storage and reload before accepting payment.':'This bill may already be saved. Check its status before taking payment again.'}</p>
     {pending.key&&<p className="break-all text-xs text-slate-500">Request: {pending.key}</p>}
     {message&&<p role="status" className="rounded-xl border bg-slate-50 p-3 text-sm font-semibold">{message}</p>}
     {pending.key&&<div className="grid gap-2">
       <button type="button" autoFocus disabled={busy} onClick={onCheck} className="flex min-h-12 items-center justify-center gap-2 rounded-xl bg-blue-700 px-4 font-bold text-white disabled:opacity-50"><RefreshCw size={17}/> Check bill status</button>
       <button type="button" disabled={busy||!canRetry} onClick={onRetry} className="min-h-12 rounded-xl border border-blue-300 font-bold text-blue-800 disabled:opacity-50">Retry unchanged bill</button>
       <button type="button" disabled={busy} onClick={onAbandon} className="min-h-12 rounded-xl border border-slate-300 font-bold text-slate-700 disabled:opacity-50">Close unsaved request after payment check</button>
     </div>}
     <div className="flex gap-2 border-t pt-3 text-xs text-slate-500"><ShieldCheck size={17}/> A saved bill opens its existing receipt; an unresolved payment is never considered failed automatically.</div>
   </section>
 </div>;
}

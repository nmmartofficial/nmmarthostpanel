import React, { useRef, useState } from 'react';
import { printDirectReceipt } from '../utils/pos/directThermalReceipt.js';

// Memory-only: reused for saved receipts in this tab, never written to disk.
let sessionPairingCode = '';

export default function DirectThermalPrintButton({invoice,appConfig,buttonClass,disabled=false,onBusyChange}){
  const [shown,setShown]=useState(false);
  const [code,setCode]=useState(()=>sessionPairingCode);
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState('');
  const pending=useRef(false);
  async function send(){
    if(pending.current || disabled || !invoice)return;
    pending.current=true;setBusy(true);onBusyChange?.(true);setNotice('');
    try{
      const result=await printDirectReceipt(invoice,appConfig,code.trim());
      sessionPairingCode=code.trim();
      setNotice(result.status==='validated'?'Preview test passed. No paper printed.':
        'Sent to the Windows print queue. Check the receipt before trying again.');
    }catch(error){setNotice(error.message);}
    finally{pending.current=false;setBusy(false);onBusyChange?.(false);}
  }
  return <>
    <button type="button" className={buttonClass} disabled={disabled||!invoice||busy} onClick={()=>setShown(v=>!v)}>
      Direct Print · RETSOL
    </button>
    {shown && <div className="flex flex-wrap items-center gap-2 rounded border p-2">
      <label className="text-xs font-bold">Windows helper pairing code
        <input type="password" autoComplete="off" spellCheck={false} placeholder="Code on the Windows PC"
          value={code} disabled={busy} onChange={e=>{sessionPairingCode='';setCode(e.target.value);}} maxLength={32} className="ml-2 rounded border p-2" />
      </label>
      <button type="button" disabled={busy||disabled||!invoice} className={buttonClass} onClick={()=>void send()}>
        {busy?'Sending…':'Print this saved bill'}
      </button>
      {notice && <p role="status" className="w-full text-xs">{notice}</p>}
      <p className="w-full text-xs text-slate-600">Use only one print method per copy. Check the printer and queue before retrying or using the browser fallback.</p>
    </div>}
  </>;
}

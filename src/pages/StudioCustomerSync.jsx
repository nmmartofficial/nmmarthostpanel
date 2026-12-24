import {useEffect,useRef,useState} from 'react';
import {isSupabaseMock,supabaseConfig} from '../supabase';
import {checkCustomerStudioConfig} from '../utils/studioCustomerSync';

export default function StudioCustomerSync({tenant,company,published}) {
  const [result,setResult]=useState(null);
  const pending=useRef(null);
  useEffect(()=>()=>pending.current?.abort(),[]);
  async function check(){
    const controller=new AbortController();
    pending.current=controller;
    setResult({status:'loading'});
    const timeout=setTimeout(()=>controller.abort(),10000);
    try {
      const next=await checkCustomerStudioConfig({
        config:supabaseConfig,mock:isSupabaseMock,tenant,company,expected:published,signal:controller.signal,
      });
      setResult(next);
    } finally {
      clearTimeout(timeout);
      pending.current=null;
    }
  }
  return <section className="space-y-2 rounded-xl border p-3" aria-label="Customer sync readiness">
    <h4 className="font-bold">Customer sync readiness</h4>
    <p>Check what the public settings API returns for this store. This reads the published revision, not your draft, and changes nothing.</p>
    <button type="button" className="rounded-lg border px-3 py-2 disabled:opacity-50"
      disabled={result?.status==='loading'} onClick={check}>Check published API</button>
    <p role="status">{
      result?.status==='loading' ? 'Checking published settings…' :
      result?.status==='match' ? `Public API matches revision ${result.revision}. Store Hours: ${result.hoursEnabled?'enabled':'off'}.` :
      result?.status==='mismatch' ? `Public revision ${result.revision} or Store Hours differs from the loaded published settings. Reload Studio and check again.` :
      result?.status==='invalid' ? 'Public API did not return a valid revision and Store Hours configuration.' :
      result?.status==='unavailable' ? 'Could not verify the public settings API. Check the store connection and retry.' : ''
    }</p>
    <p className="text-slate-600">This does not verify the website or Android display, checkout enforcement, or promotional notification delivery.</p>
  </section>;
}

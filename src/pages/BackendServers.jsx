import React,{useEffect,useState} from 'react';
import {supabase} from '../supabase';

const configuredUrl=import.meta.env.VITE_BACKEND_CONTROL_URL;
function controlUrl(){
  try{
    const u=new URL(configuredUrl);
    if(u.username||u.password||u.search||u.hash||
      (u.protocol!=='https:'&&!(import.meta.env.DEV&&u.protocol==='http:'&&u.hostname==='localhost')))return null;
    return u.origin;
  }catch{return null;}
}
const base=controlUrl();
export default function BackendServers(){
  const [status,setStatus]=useState(null),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);
  const [reason,setReason]=useState('');
  async function request(path,body){
    const {data,error}=await supabase.auth.getSession();
    if(error||!data.session?.access_token)throw new Error('Sign in as an authorized administrator.');
    const response=await fetch(base+path,{method:body?'POST':'GET',redirect:'error',
      headers:{Authorization:'Bearer '+data.session.access_token,...(body?{'Content-Type':'application/json'}:{})},
      ...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(body?50000:10000)});
    const result=await response.json();
    if(!response.ok)throw new Error(result.error||'Server control unavailable.');
    return result;
  }
  async function refresh(){
    if(!base)return;
    setBusy(true);setMessage('');
    try{setStatus(await request('/control/status'));}
    catch(e){setStatus(null);setMessage(e.message||'Unable to check servers.');}
    finally{setBusy(false);}
  }
  useEffect(()=>{void refresh();},[]);
  async function change(target){
    if(!status?.configured||!reason.trim()||!window.confirm('Switch live traffic to '+target+'? Orders may pause while the servers are checked.'))return;
    setBusy(true);setMessage('');
    try{
      await request('/control/switch',{target,confirm:target,reason:reason.trim()});
      setStatus(await request('/control/status'));setReason('');setMessage('Server switch confirmed.');
    }catch(e){setMessage(e.message||'Switch could not be confirmed.');setStatus(null);}
    finally{setBusy(false);}
  }
  if(!base)return <div className="rounded-xl border bg-slate-50 p-4 text-sm">
    <strong>Server control is not connected</strong>
    <p className="mt-2">The independent gateway and synchronization coordinator must be configured before switching servers.</p>
  </div>;
  return <section className="space-y-3 rounded-xl border p-4">
    <p className="text-sm text-slate-600">Monitor both servers. Switching requires the coordinator to confirm that the previous writer is fenced and the target is ready.</p>
    <button type="button" disabled={busy} className="rounded border px-3 py-2" onClick={refresh}>Refresh status</button>
    {status&&<>
      <p className="font-semibold">Active server · {status.active}</p>
      {['primary','standby'].map(name=><div key={name} className="flex items-center justify-between rounded border p-2">
        <span>{name==='primary'?'Supabase':'Self-hosted'} · {status.servers?.[name]||'Unknown'}</span>
        <button type="button" className="rounded border px-2 py-1 disabled:opacity-40" disabled={busy||!status.configured||
          status.active===name||status.servers?.[name]!=='reachable'||(status.pending&&status.pendingTarget!==name)||!reason.trim()}
          onClick={()=>change(name)}>{status.pendingTarget===name?'Retry switch':'Switch'}</button>
      </div>)}
      {!status.configured&&<p>Switching is disabled until gateway setup is complete.</p>}
      {status.pending&&<p role="alert">A switch is pending. Traffic is paused until the coordinator confirms recovery.</p>}
      <label className="block text-sm">Reason for switch
        <input className="mt-1 w-full rounded border p-2" maxLength={300} value={reason} onChange={e=>setReason(e.target.value)}/>
      </label>
    </>}
    <p role="status" className="text-sm">{message}</p>
  </section>;
}

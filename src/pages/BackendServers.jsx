import React,{useEffect,useState} from 'react';
import {supabase} from '../supabase';
import CatalogServerPublishing from './CatalogServerPublishing';

function controlUrl(){
  try{
    const u=new URL(import.meta.env.VITE_BACKEND_CONTROL_URL);
    if(u.username||u.password||u.search||u.hash||
      (u.protocol!=='https:'&&!(import.meta.env.DEV&&u.protocol==='http:'&&u.hostname==='localhost')))return null;
    return u.origin;
  }catch{return null;}
}
const base=controlUrl();
const servers=[['primary','Cloud Supabase'],['standby','Self-hosted']];
const checks=[['primary','Cloud address and public key'],['standby','Self-hosted address and public key'],
  ['coordinator','Synchronization and switching coordinator'],['adminAuth','Administrator authentication']];
const labels={reachable:'Reachable',unreachable:'Unreachable',unconfigured:'Not configured',unauthorized:'Access rejected'};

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
  async function connectBoth(){
    if(!base)return;
    setBusy(true);setMessage('');
    try{
      const result=await request('/control/connect',{});
      setStatus(result);
      setMessage(result.connected?'Both server APIs are reachable. Sync and switching readiness are shown separately.':'Connection incomplete. Check each server status and gateway configuration.');
    }catch(e){setStatus(null);setMessage(e.message||'Connection check failed.');}
    finally{setBusy(false);}
  }
  useEffect(()=>{void refresh();},[]);
  async function change(target){
    if(!status?.configured||!reason.trim()||!window.confirm('Request gateway switch to '+target+'? Traffic may pause while the coordinator checks readiness.'))return;
    setBusy(true);setMessage('');
    try{
      await request('/control/switch',{target,confirm:target,reason:reason.trim()});
      setStatus(await request('/control/status'));setReason('');setMessage('Gateway switch confirmed.');
    }catch(e){setMessage(e.message||'Switch could not be confirmed. Refresh status before retrying.');setStatus(null);}
    finally{setBusy(false);}
  }
  return <section className="space-y-3 rounded-xl border p-4">
    <h4 className="font-semibold">Cloud and self-hosted servers</h4>
    <p className="text-sm text-slate-600">Check both servers and manage gateway routing. A reachable server alone does not confirm data synchronization or switch readiness.</p>
    {!base&&<div role="status" className="rounded-lg border bg-slate-50 p-3 text-sm">
      <strong>Gateway connection required</strong>
      <p className="mt-1">Configure the gateway HTTPS address in the admin deployment and its server-side credentials. No live routing has been changed.</p>
      <p className="mt-1 text-xs">The server administrator must also configure the synchronization coordinator before switching.</p>
    </div>}
    <button type="button" disabled={!base||busy} onClick={connectBoth}
      className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
      {busy?'Checking connections…':'Connect both servers'}
    </button>
    <p className="text-xs text-slate-600">Checks the gateway’s configured Cloud and Self connections. Gateway credentials must be set on the server first. This action does not start sync or switch live traffic.</p>
    {servers.map(([name,label])=><div key={name} className="space-y-1 rounded-lg border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2"><strong>{label}</strong>
        <span className="text-xs">{labels[status?.servers?.[name]]||'Not checked'}</span></div>
      {status?.endpoints?.[name]&&<p className="break-all text-xs text-slate-600">{status.endpoints[name]}</p>}
      {status?.configured&&<button type="button" className="rounded border px-3 py-1 text-xs disabled:opacity-40"
        disabled={busy||status.active===name||status.servers?.[name]!=='reachable'||
          (status.pending&&status.pendingTarget!==name)||!reason.trim()}
        onClick={()=>change(name)}>{status.pendingTarget===name?'Retry switch':'Request switch'}</button>}
    </div>)}
    {base&&<button type="button" disabled={busy} className="rounded border px-3 py-2 text-sm" onClick={refresh}>
      {busy?'Checking…':'Refresh server status'}</button>}
    {status&&<>
      <p className="text-sm font-semibold">{status.configured?'Gateway routing':'Gateway routing disabled'} · {status.configured?(servers.find(([k])=>k===status.active)?.[1]||'Unknown'):'Not active'}</p>
      {status.checkedAt&&<p className="text-xs text-slate-600">Checked {new Date(status.checkedAt).toLocaleString()}</p>}
      <p className="text-sm">Data sync · {status.sync ? `${status.sync.state} (${status.sync.mode})` : 'Not connected'}</p>
      {status.sync?.finishedAt&&<p className="text-xs text-slate-600">Last cycle {new Date(status.sync.finishedAt).toLocaleString()}</p>}
      <ul className="space-y-1 text-xs">{checks.map(([key,label])=><li key={key}>
        {label} · {status.configuration?.[key]?'Configured':'Not configured'}</li>)}</ul>
      {status.pending&&<p role="alert" className="text-sm text-amber-800">A switch is pending. The coordinator must confirm recovery before traffic resumes.</p>}
      {status.configured&&<label className="block text-sm">Reason for switch
        <input className="mt-1 w-full rounded border p-2" maxLength={300} value={reason} onChange={e=>setReason(e.target.value)}/>
      </label>}
    </>}
    <p className="text-xs text-slate-600">This status describes the gateway. Direct app connections are unaffected until the app is configured to use it.</p>
    <p role="status" className="text-sm">{message}</p>
    <CatalogServerPublishing request={request} available={!!base&&!!status?.configuration?.coordinator&&!status?.pending}/>
  </section>;
}

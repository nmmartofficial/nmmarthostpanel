import React, { useEffect, useState } from 'react';
import { supabase } from '../supabase';

function validate({data,error}) {
  if (error || data?.version !== 1 || !Number.isSafeInteger(data.revision) ||
    data.revision < 0 || typeof data.enabled !== 'boolean' || typeof data.notice !== 'string') {
    throw error || new Error('Invalid config');
  }
  return data;
}

export default function StudioSettings({tenant, company}) {
  const [config,setConfig] = useState(null);
  const [reload,setReload] = useState(0);
  const [busy,setBusy] = useState(true);
  const [status,setStatus] = useState('');
  useEffect(() => {
    let active = true;
    async function load() {
      setBusy(true);
      setStatus('Loading…');
      try {
        const value = validate(await supabase.rpc('read_studio_config',{p_tenant:tenant,p_company:company}));
        if (active) { setConfig(value); setStatus(''); }
      } catch {
        if (active) setStatus('Studio unavailable. Check store mapping and database setup.');
      } finally {
        if (active) setBusy(false);
      }
    }
    load();
    return () => { active=false; };
  },[tenant,company,reload]);
  async function save() {
    setBusy(true);
    try {
      const value = validate(await supabase.rpc('save_studio_config',{
        p_tenant:tenant,p_company:company,p_revision:config.revision,
        p_enabled:config.enabled,p_notice:config.notice.trim()
      }));
      setConfig(value);
      setStatus('Saved for '+company);
    } catch (error) {
      setStatus(error.code==='P0001' ? 'Another admin saved changes. Reload before editing.' : 'Save unconfirmed. Reload to verify.');
    } finally { setBusy(false); }
  }
  return <section className="rounded-xl border p-4 space-y-3 text-sm">
    <h3 className="font-bold">App Studio · Home notice · {company}</h3>
    {config && <fieldset disabled={busy} className="space-y-2">
      <label><input type="checkbox" checked={config.enabled} onChange={e=>{setStatus('');setConfig({...config,enabled:e.target.checked});}} /> Show on home</label>
      <textarea className="block w-full rounded-lg border p-2" aria-label="Public notice" placeholder="Public message · 160 characters" maxLength={160}
        value={config.notice} onChange={e=>{setStatus('');setConfig({...config,notice:e.target.value});}} />
      <button type="button" className="rounded-lg bg-slate-900 text-white px-4 py-2 disabled:opacity-50"
        disabled={config.enabled && !config.notice.trim()} onClick={save}>Save notice</button>
    </fieldset>}
    <p role="status">{status}</p>
    <button type="button" disabled={busy} className="underline" onClick={()=>setReload(n=>n+1)}>Reload saved notice</button>
  </section>;
}

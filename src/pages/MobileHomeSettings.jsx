import StudioSettings from "./StudioSettings";
import React, { useEffect, useState } from 'react';
import { ArrowUp, ArrowDown, Smartphone } from 'lucide-react';
import { supabase } from '../supabase';
import { defaults, labels, moveSection, loadLayout, saveLayout, sameLayout } from './mobileLayout.js';

const initial = {sections:defaults,hidden:[]};

export default function MobileHomeSettings({ user, uploadImage }) {
  const tenant = user?.tenant_id;
  const company = user?.company_code;
  if (!tenant || !company || !['admin','super_admin'].includes(String(user?.role).toLowerCase())) return null;
  return <React.Fragment key={tenant+":"+company}><StudioSettings uploadImage={uploadImage} tenant={tenant} company={company}><Editor tenant={tenant} company={company} /></StudioSettings></React.Fragment>;
}

function Editor({tenant,company}) {
  const [layout,setLayout]=useState(null);
  const [saved,setSaved]=useState(null);
  const [reload,setReload]=useState(0);
  const [busy,setBusy]=useState(true);
  const [message,setMessage]=useState('');
  const [failed,setFailed]=useState(false);
  const dirty=layout && !sameLayout(layout,saved ?? initial);
  const canSave=layout && (dirty || saved === null) && !busy && !failed;
  useEffect(()=>{
    let active=true;
    setBusy(true);
    setFailed(false);
    setMessage('Loading store layout…');
    loadLayout(supabase,tenant,company).then(value=>{
      if (!active) return;
      setSaved(value);
      setLayout(value ?? initial);
      setMessage(value ? 'Loaded from Supabase' : 'Using the default app layout');
    }).catch(()=>{
      if (!active) return;
      setFailed(true);
      setMessage('Could not load this store. Retry before saving.');
    }).finally(()=>{if(active)setBusy(false)});
    return ()=>{active=false};
  },[tenant,company,reload]);

  useEffect(()=>{
    if (!dirty) return;
    const warn=e=>{e.preventDefault();e.returnValue=''};
    window.addEventListener('beforeunload',warn);
    return ()=>window.removeEventListener('beforeunload',warn);
  },[dirty]);

  function edit(next) {
    setLayout(next);
    setFailed(false);
    setMessage('');
  }

  async function save(){
    if (!canSave) return;
    setBusy(true);
    setFailed(false);
    try {
      const result=await saveLayout(supabase,tenant,company,saved,layout);
      setSaved(result);
      setMessage('Verified in Supabase. Reopen Home in the updated app to refresh.');
    } catch(error) {
      setFailed(true);
      setMessage(error.message==='conflict' ? 'Another admin changed the layout. Reload before editing.' :
        'Save not confirmed. Reload to check the stored layout.');
    } finally {setBusy(false)}
  }

  const visible=layout?.sections.filter(key=>!layout.hidden.includes(key)) ?? [];
  return <details open className="rounded-2xl border border-blue-200 bg-white shadow-sm overflow-hidden">
    <summary className="cursor-pointer bg-gradient-to-r from-blue-800 to-blue-600 p-4 text-sm font-bold text-white">
      Mobile Home · {company} {layout && ' · '+visible.length+' of 12 visible'}
    </summary>
    <div className="p-4">
      <div className="flex items-center justify-between gap-3 text-sm">
        <span role="status" className={failed?'text-red-700':dirty?'text-amber-800':'text-slate-600'}>
          {busy && layout ? 'Checking Supabase…' : message || (dirty?'Unsaved changes':'No changes')}
        </span>
        <button type="button" disabled={busy} className="rounded-lg border px-3 py-2 font-semibold text-blue-800"
          onClick={()=>{if(!dirty || window.confirm('Discard this draft and reload from Supabase?'))setReload(n=>n+1)}}>Reload</button>
      </div>
      {layout && <fieldset disabled={busy} className="min-w-0">
        <p className="my-3 text-sm text-slate-600">Select sections and move them with the arrows. Save separately from company settings.</p>
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_260px]">
          <div className="divide-y rounded-xl border">
            {layout.sections.map((id,i)=><div key={id} className="flex items-center gap-1 px-2 py-1">
              <label className="flex min-w-0 flex-1 items-center gap-2 text-sm font-medium text-slate-800">
                <input type="checkbox" className="h-4 w-4 shrink-0 accent-blue-700" checked={!layout.hidden.includes(id)}
                  disabled={visible.length===1 && visible.includes(id)}
                  onChange={e=>edit({...layout,hidden:e.target.checked?layout.hidden.filter(k=>k!==id):[...layout.hidden,id]})}/>
                {i+1}. {labels[id]}
              </label>
              {[-1,1].map(d=><button type="button" key={d} className="rounded-lg p-2 text-blue-800 hover:bg-blue-50 disabled:opacity-25"
                disabled={i+d<0 || i+d>=layout.sections.length} aria-label={'Move '+labels[id]+(d<0?' up':' down')}
                onClick={()=>edit({...layout,sections:moveSection(layout.sections,i,d)})}>
                {d<0?<ArrowUp size={17}/>:<ArrowDown size={17}/>}
              </button>)}
            </div>)}
          </div>
          <aside className="rounded-2xl bg-slate-100 p-3">
            <h4 className="flex items-center gap-2 rounded-xl bg-blue-700 p-3 text-sm font-bold text-white"><Smartphone size={18}/>Section preview</h4>
            <ol>{visible.map(id=><li key={id} className="mt-2 rounded-lg bg-white p-2 text-xs font-semibold text-slate-700 shadow-sm">{labels[id]}</li>)}</ol>
          </aside>
        </div>
        <div className="mt-4 flex flex-wrap gap-3 text-sm font-semibold">
          <button type="button" disabled={!canSave} onClick={save} className="rounded-lg bg-blue-700 px-4 py-2 text-white disabled:opacity-50">Save mobile layout</button>
          <button type="button" onClick={()=>edit(saved ?? initial)}>Undo changes</button>
          <button type="button" onClick={()=>edit(initial)}>Preview defaults</button>
        </div>
      </fieldset>}
    </div>
  </details>;
}

import React, { useEffect, useState } from 'react';
import { ArrowUp, ArrowDown } from 'lucide-react';
import { supabase } from '../supabase';
import { defaults, labels, moveSection, isLayout } from './mobileLayout.js';

export default function MobileHomeSettings({ user }) {
  const [layout, setLayout] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const tenant = user?.tenant_id;
  const company = user?.company_code;
  const allowed = ['admin','super_admin'].includes(String(user?.role).toLowerCase());
  useEffect(() => {
    if (!tenant || !company || !allowed) return;
    let active = true;
    setLayout(null);
    supabase.from('home_config').select('value').eq('key','mobile_home_v1')
      .eq('tenant_id',tenant).eq('company_code',company).maybeSingle().then(({data,error}) => {
        if (!active) return;
        if (error || (data && !isLayout(data.value))) setMessage('Layout could not be loaded. Refresh to retry.');
        else setLayout(data?.value ?? {sections:defaults,hidden:[]});
      });
    return () => { active=false; };
  },[tenant,company,allowed]);
  if (!tenant || !company || !allowed) return null;
  function edit(next) {
    setMessage('Unsaved layout changes');
    setLayout(next);
  }
  async function save() {
    if (!isLayout(layout) || busy) return;
    setBusy(true);
    try {
      const {data,error} = await supabase.rpc('save_mobile_home',{
        p_tenant:tenant,p_company:company,p_sections:layout.sections,p_hidden:layout.hidden
      });
      if (error || !isLayout(data) || JSON.stringify(data.sections)!==JSON.stringify(layout.sections)
        || JSON.stringify(data.hidden)!==JSON.stringify(layout.hidden)) throw Error();
      setMessage('Saved. Reopen Home in the updated app to see changes.');
    } catch { setMessage('Save not confirmed. Refresh and check the layout.'); }
    finally { setBusy(false); }
  }
  return <details className="rounded-xl border border-blue-200 p-4 bg-blue-50/40">
    <summary className="font-bold text-blue-800 cursor-pointer">Mobile Home · 12 sections</summary>
    <p className="my-3 text-sm">Check sections to show them. Use arrows to change their order. Save this layout separately from company settings.</p>
    {layout && <fieldset disabled={busy}>
      {layout.sections.map((id,i) => <div key={id} className="flex items-center gap-2 border-b py-2">
        <label className="flex items-center gap-2 flex-1 text-sm">
          <input type="checkbox" checked={!layout.hidden.includes(id)}
            disabled={layout.hidden.length===11 && !layout.hidden.includes(id)}
            onChange={e=>edit({...layout, hidden:e.target.checked ? layout.hidden.filter(k=>k!==id) : [...layout.hidden,id]})}/>
          {i+1}. {labels[id]}
        </label>
        {[-1,1].map(d=><button type="button" key={d} className="p-2 bg-white rounded border disabled:opacity-30"
          disabled={i+d<0 || i+d>=layout.sections.length} aria-label={'Move '+labels[id]+(d<0?' up':' down')}
          onClick={()=>edit({...layout,sections:moveSection(layout.sections,i,d)})}>
          {d<0?<ArrowUp size={16}/>:<ArrowDown size={16}/>}
        </button>)}
      </div>)}
      <button type="button" onClick={save} className="mt-3 bg-blue-700 text-white rounded-lg px-4 py-2">{busy?'Saving…':'Save mobile layout'}</button>
      <button type="button" className="ml-3 text-sm" onClick={()=>edit({sections:defaults,hidden:[]})}>Reset preview</button>
    </fieldset>}
    <p role="status" className="text-sm mt-2">{message}</p>
  </details>;
}

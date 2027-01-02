import React, {useEffect, useState} from 'react';
import {supabase} from '../supabase';
import {smartDefaults, smartProblem} from '../utils/smartCommerce';

const field='block w-full rounded-lg border border-slate-300 bg-white p-2 text-sm';
const box='space-y-2 rounded-xl border border-slate-200 p-3';
const button='rounded-lg border px-3 py-2 text-sm disabled:opacity-50';
function Input({label,value,onChange,type='text',maxLength,...rest}) {
  return <label className="block text-xs">{label}<input className={field} type={type}
    value={value} maxLength={maxLength} onChange={e=>onChange(e.target.value)} {...rest}/></label>;
}
function Toggle({label,value,onChange}) {
  return <label className="flex items-center gap-2"><input type="checkbox" checked={value}
    onChange={e=>onChange(e.target.checked)}/>{label}</label>;
}
export default function SmartCommerceControls({tenant,company}) {
  const [state,setState]=useState(null);
  const [config,setConfig]=useState(smartDefaults);
  const [tab,setTab]=useState('Festival themes');
  const [busy,setBusy]=useState(true);
  const [message,setMessage]=useState('');
  const [reload,setReload]=useState(0);
  useEffect(()=>{
    let active=true;
    setBusy(true);setState(null);setMessage('');
    supabase.rpc('manage_smart_commerce',{p_tenant:tenant,p_company:company,p_action:'read'})
      .then(({data,error})=>{
        if(!active)return;
        if(error||!data){setMessage('Smart tools are not connected. Check the database migration and admin access.');return;}
        setState(data);setConfig(data.draft||data.live);
      }).catch(()=>{if(active)setMessage('Could not load settings.');})
      .finally(()=>{if(active)setBusy(false);});
    return ()=>{active=false;};
  },[tenant,company,reload]);
  const change=patch=>{setConfig(c=>({...c,...patch}));setMessage('');};
  const row=(key,i,patch)=>change({[key]:config[key].map((v,n)=>n===i?{...v,...patch}:v)});
  const remove=(key,i)=>change({[key]:config[key].filter((_,n)=>n!==i)});
  const append=(key,value)=>change({[key]:[...config[key],value]});
  const problem=smartProblem(config);
  async function save(action,index) {
    if((action==='draft'||action==='publish')&&problem)return;
    if(action==='publish'&&!window.confirm('Publish these smart tools for this store?'))return;
    if(action==='discard'&&!window.confirm('Discard the shared draft and local edits?'))return;
    setBusy(true);setMessage('');
    try {
      const {data,error}=await supabase.rpc('manage_smart_commerce',{p_tenant:tenant,p_company:company,
        p_action:action,p_revision:state.revision,p_config:['draft','publish'].includes(action)?config:null,p_history_index:index??null});
      if(error||!data)throw error||new Error();
      setState(data);setConfig(data.draft||data.live);
      setMessage(action==='publish'?'Published.':action==='restore'?'Previous version loaded as draft.':action==='discard'?'Draft discarded.':'Draft saved.');
    } catch {setMessage('Save unconfirmed or settings changed elsewhere. Reload before retrying.');}
    finally {setBusy(false);}
  }
  const tabs=['Festival themes','Search synonyms','Substitutions','Recommendations','Buy again','Delivery slots','Preview & reset','Versions'];
  const listInput=(label,values,onChange)=><Input label={label} value={values.join(', ')} maxLength={480}
    onChange={v=>onChange(v.split(',').map(x=>x.trim()))}/>;
  return <section className="space-y-4">
    <p className="text-xs text-slate-600">These settings save independently of App Studio. Publish makes the settings available to connected apps. Delivery capacity requires checkout integration.</p>
    <div className="flex flex-wrap gap-2">{tabs.map(t=><button type="button" key={t} className={button}
      aria-pressed={tab===t} onClick={()=>setTab(t)}>{t}</button>)}</div>
    {state&&<fieldset disabled={busy} className="space-y-3">
      {tab==='Festival themes'&&<>
        {config.festivals.map((f,i)=><div className={box} key={i}>
          <Input label="Festival name" value={f.name} maxLength={60} onChange={name=>row('festivals',i,{name})}/>
          {['start','end'].map(k=><Input key={k} label={k+' (IST date)'} type="date" value={f[k]} onChange={v=>row('festivals',i,{[k]:v})}/>)}
          {['primary','accent'].map(k=><Input key={k} label={k} type="color" value={f[k]} onChange={v=>row('festivals',i,{[k]:v})}/>)}
          <Input label="Optional HTTPS image URL" value={f.image} maxLength={1024} onChange={image=>row('festivals',i,{image})}/>
          <button type="button" className={button} onClick={()=>remove('festivals',i)}>Remove</button>
        </div>)}
        <button type="button" className={button} disabled={config.festivals.length>=12}
          onClick={()=>append('festivals',{name:'',start:'',end:'',primary:'#076B58',accent:'#FFD982',image:''})}>Add festival</button>
      </>}
      {tab==='Search synonyms'&&<>
        <p className="text-xs">Add equivalent search terms, for example दूध, milk. Each group needs 2–8 terms.</p>
        {config.synonyms.map((g,i)=><div className={box} key={i}>
          <Input label="Terms separated by commas" value={g.join(',')} maxLength={480}
            onChange={v=>change({synonyms:config.synonyms.map((x,n)=>n===i?v.split(','):x)})}/>
          <button type="button" className={button} onClick={()=>remove('synonyms',i)}>Remove</button>
        </div>)}
        <button type="button" className={button} disabled={config.synonyms.length>=50} onClick={()=>append('synonyms',['',''])}>Add group</button>
      </>}
      {tab==='Substitutions'&&<>
        <p className="text-xs">Use catalog product IDs. Only active, in-stock alternatives from this store are returned.</p>
        {config.substitutions.map((s,i)=><div className={box} key={i}>
          <Input label="Original product ID" value={s.product} onChange={product=>row('substitutions',i,{product})}/>
          <Input label="Alternative IDs separated by commas" value={s.alternatives.join(',')} onChange={v=>row('substitutions',i,{alternatives:v.split(',').map(x=>x.trim())})}/>
          <button type="button" className={button} onClick={()=>remove('substitutions',i)}>Remove</button>
        </div>)}
        <button type="button" className={button} disabled={config.substitutions.length>=100}
          onClick={()=>append('substitutions',{product:'',alternatives:['']})}>Add mapping</button>
      </>}
      {['Recommendations','Buy again'].includes(tab)&&(()=>{
        const key=tab==='Recommendations'?'recommendations':'buyAgain';
        const v=config[key];
        return <div className={box}>
          <Toggle label={'Enable '+tab} value={v.enabled} onChange={enabled=>change({[key]:{...v,enabled}})}/>
          <Input label="Maximum products" type="number" min={1} max={30} value={v.limit}
            onChange={n=>change({[key]:{...v,limit:Number(n)}})}/>
          <p className="text-xs">{key==='recommendations'?'Related products use the same category and current stock.':'Use the customer’s own order history in the app; this setting controls display.'}</p>
        </div>;
      })()}
      {tab==='Delivery slots'&&<>
        <Toggle label="Enable weekly schedule" value={config.delivery.enabled} onChange={enabled=>change({delivery:{...config.delivery,enabled}})}/>
        <p className="text-xs">Times use IST. Capacity is a configured limit and is not reserved by this tool.</p>
        {config.delivery.slots.map((s,i)=>{
          const update=patch=>change({delivery:{...config.delivery,slots:config.delivery.slots.map((x,n)=>n===i?{...x,...patch}:x)}});
          return <div key={i} className={box}>
            <label className="block text-xs">Day<select className={field} value={s.day} onChange={e=>update({day:Number(e.target.value)})}>
              {['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'].map((d,n)=><option key={d} value={n+1}>{d}</option>)}
            </select></label>
            {['start','end'].map(k=><Input key={k} type="time" label={k} value={s[k]} onChange={v=>update({[k]:v})}/>)}
            <Input label="Capacity" type="number" min={1} max={1000} value={s.capacity} onChange={v=>update({capacity:Number(v)})}/>
            <button type="button" className={button} onClick={()=>change({delivery:{...config.delivery,slots:config.delivery.slots.filter((_,n)=>n!==i)}})}>Remove</button>
          </div>;
        })}
        <button type="button" className={button} disabled={config.delivery.slots.length>=40}
          onClick={()=>change({delivery:{...config.delivery,slots:[...config.delivery.slots,{day:1,start:'09:00',end:'12:00',capacity:10}]}})}>Add slot</button>
      </>}
      {tab==='Versions'&&<>
        {!state.history.length&&<p>No previous publications yet.</p>}
        {state.history.map((_,i)=><button key={i} type="button" className={button}
          onClick={()=>{if(window.confirm('Load this version as the shared draft?'))save('restore',i);}}>Restore previous version {i+1} to draft</button>)}
      </>}
      {tab==='Preview & reset'&&<>
        <h4 className="font-semibold">Settings preview</h4>
        <p className="text-xs">This preview uses the current unsaved settings.</p>
        {config.festivals.map((f,i)=><div key={i} className={box} style={{background:f.primary,color:f.accent}}>
          <strong>{f.name||'Festival'}</strong><p>{f.start} – {f.end}</p>
        </div>)}
        <div className={box}>
          <p>Search groups · {config.synonyms.length}</p>
          <p>Substitution mappings · {config.substitutions.length}</p>
          <p>Recommendations · {config.recommendations.enabled?'On':'Off'}</p>
          <p>Buy again · {config.buyAgain.enabled?'On':'Off'}</p>
          <p>Delivery schedule · {config.delivery.enabled?config.delivery.slots.length+' slots':'Off'}</p>
        </div>
        <button type="button" className={button} onClick={()=>{
          if(window.confirm('Reset local settings to defaults? Published settings stay unchanged until you publish.')) {
            setConfig(structuredClone(smartDefaults));setMessage('Defaults loaded locally.');
          }
        }}>Reset local settings</button>
      </>}
    </fieldset>}
    {state&&<div className="flex flex-wrap gap-2">
      <button type="button" className={button} disabled={busy||!!problem} onClick={()=>save('draft')}>Save draft</button>
      <button type="button" className={button} disabled={busy||!!problem} onClick={()=>save('publish')}>Publish</button>
      {state.draft&&<button type="button" className={button} disabled={busy} onClick={()=>save('discard')}>Discard draft</button>}
    </div>}
    <p role="status" className="text-xs">{problem||message}</p>
    <button type="button" className={button} disabled={busy} onClick={()=>{
      if(!state||window.confirm('Reload and discard unsaved edits?'))setReload(n=>n+1);
    }}>Reload</button>
  </section>;
}

import React, {useEffect,useState} from 'react';
import {supabase} from '../supabase';
import { blockTypes, contactHref, corners, flashClock, pagePath, textKeys } from '../utils/studioEngagement';
export const engagementSections=['Flash Sale','Floating Button','App Text Manager','Custom Page Builder'];
const blankBlock={type:'Text',title:'',body:'',target:''};
const blankPage={title:'',slug:'',enabled:false,blocks:[]};
const cls='w-full rounded-lg border bg-white p-2 mt-1';
function Field({label,value,onChange,limit,type='text',placeholder}){
  return <label className="block text-xs font-medium">{label}<input className={cls} value={value} onChange={e=>onChange(e.target.value)} maxLength={limit} type={type} placeholder={placeholder}/></label>;
}
function Choice({label,value,items,onChange}){
  return <label className="block text-xs">{label}<select className={cls} value={value} onChange={e=>onChange(e.target.value)}>{items.map(a=><option key={a}>{a}</option>)}</select></label>;
}
function Toggle({value,onChange,children}){
  return <label className="flex gap-2 items-center"><input type="checkbox" checked={value} onChange={e=>onChange(e.target.checked)}/>{children}</label>;
}
function Pages({pages,save}){
  const [selected,pick]=useState(0);
  const [drag,setDrag]=useState(null);
  const page=pages[selected];
  const setPage=p=>save(pages.map((old,i)=>i===selected?{...old,...p}:old));
  const blocks=page?.blocks||[];
  const setBlock=(i,p)=>setPage({blocks:blocks.map((b,n)=>n===i?{...b,...p}:b)});
  function move(from,to){
    if(from===null||from===to||to<0||to>=blocks.length)return;
    const sorted=blocks.slice();
    sorted.splice(to,0,sorted.splice(from,1)[0]);
    setPage({blocks:sorted});
  }
  return <div className="space-y-3">
    <div className="flex gap-2 flex-wrap">{pages.map((p,i)=><button type="button" className="border rounded px-2 py-1 aria-pressed:bg-slate-200" key={i} aria-pressed={selected===i} onClick={()=>pick(i)}>{p.title||'Untitled '+(i+1)}</button>)}
    <button type="button" className="border rounded px-2 py-1" disabled={pages.length>=5} onClick={()=>{save([...pages,blankPage]);pick(pages.length);}}>+ New page</button></div>
    {page&&<><Field label="Page title" value={page.title} limit={90} onChange={title=>setPage({title})}/>
    <Field label="Page URL slug" value={page.slug} limit={60} onChange={slug=>setPage({slug})}/>
    {page.slug&&<p className="text-xs">{pagePath(page.slug)}</p>}
    <Toggle value={page.enabled} onChange={enabled=>setPage({enabled})}>Show when published</Toggle>
    {blocks.map((b,i)=><div key={i} className="border rounded-xl p-3 space-y-2" onDragOver={ev=>ev.preventDefault()} onDrop={ev=>{ev.preventDefault();move(drag,i);setDrag(null);}}>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span draggable onDragStart={ev=>{ev.dataTransfer.setData('text/plain',String(i));setDrag(i);}} onDragEnd={()=>setDrag(null)} className="cursor-grab font-bold">↕ Section {i+1}</span>
        <button type="button" disabled={i===0} onClick={()=>move(i,i-1)}>Move up</button>
        <button type="button" disabled={i===blocks.length-1} onClick={()=>move(i,i+1)}>Move down</button>
        <button type="button" className="text-red-700" onClick={()=>setPage({blocks:blocks.filter((_,n)=>n!==i)})}>Remove section</button>
      </div>
      <Choice label="Section type" value={b.type} items={blockTypes} onChange={type=>setBlock(i,{type,target:''})}/>
      <Field label="Heading or label" value={b.title} limit={90} onChange={title=>setBlock(i,{title})}/>
      <label className="block text-xs">Text<textarea className={cls} value={b.body} maxLength={600} onChange={e=>setBlock(i,{body:e.target.value})}/></label>
      {b.type!=='Text'&&<Field label={b.type==='Products'?'Product IDs, comma separated':b.type==='Button'?'Button link':'HTTPS image URL'} value={b.target} limit={250} onChange={target=>setBlock(i,{target})}/>}
    </div>)}
    <button type="button" className="border rounded px-2 py-1" disabled={blocks.length>=6} onClick={()=>setPage({blocks:[...blocks,blankBlock]})}>+ Add section</button>
    <button type="button" className="block text-red-700 underline" onClick={()=>{if(window.confirm('Remove this page from the draft?')){save(pages.filter((_,i)=>i!==selected));pick(0);}}}>Remove page</button></>}
  </div>;
}
function OfferProductPicker({tenant,company,value,onChange}){
  const [query,setQuery]=useState('');
  const [results,setResults]=useState([]);
  const [status,setStatus]=useState('');
  useEffect(()=>{
    const term=query.trim().replace(/[^\p{L}\p{N} -]/gu,'').slice(0,60);
    if(term.length<2)return;
    let current=true;
    const timer=setTimeout(async()=>{
      try{
        const {data,error}=await supabase.from('products').select('id,name,barcode')
          .eq('tenant_id',tenant).eq('company_code',company).eq('is_active',true)
          .ilike('name','%'+term+'%').limit(10);
        if(!current)return;
        setResults(error?[]:data||[]);
        setStatus(error?'Search unavailable. Enter the product ID below.':(data||[]).length?'':'No active products found');
      }catch{if(current)setStatus('Search unavailable. Enter the product ID below.');}
    },300);
    return ()=>{current=false;clearTimeout(timer);};
  },[tenant,company,query]);
  return <div className="space-y-2">
    <Field label="Find a product" value={query} limit={60} onChange={v=>{setQuery(v);setResults([]);setStatus('');}}/>
    {status&&<p className="text-xs" role="status">{status}</p>}
    {results.map(p=><button type="button" className="block w-full text-left border rounded p-2" key={p.id} onClick={()=>{
      onChange(String(p.id));setQuery('');setResults([]);
    }}>{p.name} {p.barcode?' · '+p.barcode:''}</button>)}
    <Field label="Existing offer product ID" value={value} limit={18} onChange={onChange}/>
  </div>;
}
export function EngagementControls({section,e,edit,tenant,company}){
  const [locale,setLocale]=useState('en');
  const [filter,setFilter]=useState('');
  const set=(key,patch)=>edit({engagement:{...e,[key]:{...e[key],...patch}}});
  const f=e.flash,c=e.floating;
  return <div className="space-y-3">
    <h4 className="font-bold">{section}</h4>
    {section===engagementSections[0]&&<>
      <Toggle value={f.enabled} onChange={enabled=>set('flash',{enabled})}>Enable sale countdown</Toggle>
      <Field label="Sale heading" value={f.title} limit={72} onChange={title=>set('flash',{title})}/>
      <OfferProductPicker tenant={tenant} company={company} value={f.offerId} onChange={offerId=>set('flash',{offerId})}/>
      <Field label="Starts (IST)" type="datetime-local" value={f.start} onChange={start=>set('flash',{start})}/>
      <Field label="Ends (IST)" type="datetime-local" value={f.end} onChange={end=>set('flash',{end})}/>
      <p className="text-xs text-slate-600">Set the product discount in the existing pricing tools. This timer never overrides checkout prices.</p>
    </>}
    {section===engagementSections[1]&&<>
      <Toggle value={c.enabled} onChange={enabled=>set('floating',{enabled})}>Show floating button</Toggle>
      <Choice label="Action" value={c.action} items={['WhatsApp','Call','Customer Support']} onChange={action=>set('floating',{action,target:''})}/>
      <Field label={c.action==='Customer Support'?'Support URL':'Phone with country code'} value={c.target} limit={250} onChange={target=>set('floating',{target})}/>
      <Field label="Button label" value={c.label} limit={36} onChange={label=>set('floating',{label})}/>
      <Choice label="Position" value={c.corner} items={corners} onChange={corner=>set('floating',{corner})}/>
      <Choice label="Show on" value={c.page} items={['All','Home','Catalog','Custom pages']} onChange={page=>set('floating',{page})}/>
      <Choice label="Size" value={c.size} items={[40,48,56]} onChange={size=>set('floating',{size:Number(size)})}/>
      <Field label="Button color" type="color" value={c.color} onChange={color=>set('floating',{color})}/>
    </>}
    {section===engagementSections[2]&&<>
      <Choice label="Language" value={locale} items={['en','hi']} onChange={setLocale}/>
      <Field label="Find text" value={filter} onChange={setFilter}/>
      {Object.entries(textKeys).filter(([,label])=>label.toLowerCase().includes(filter.toLowerCase())).map(([key,label])=>
      <Field key={key} label={label} value={e.text[locale][key]} limit={90} placeholder="Use app default" onChange={v=>set('text',{[locale]:{...e.text[locale],[key]:v}})}/>)}
      <button type="button" className="underline" onClick={()=>set('text',{[locale]:Object.fromEntries(Object.keys(textKeys).map(k=>[k,'']))})}>Reset selected language</button>
    </>}
    {section===engagementSections[3]&&<Pages pages={e.pages} save={pages=>edit({engagement:{...e,pages}})}/>}
  </div>;
}
export function EngagementPreview({section,e}){
  const [now,tick]=useState(Date.now);
  useEffect(()=>{if(section!==engagementSections[0])return;const t=setInterval(()=>tick(Date.now()),1000);return ()=>clearInterval(t);},[section]);
  const clock=flashClock(e.flash,now);
  return <div className="bg-slate-100 rounded-2xl p-4 space-y-3">
    <h4 className="font-bold">Preview · {section}</h4>
    {section===engagementSections[0]&&<div className="bg-amber-100 text-amber-950 rounded-xl p-4">
      <p className="font-bold">{e.flash.title}</p><p>{clock? (clock.scheduled?'Starts in ':'Ends in ')+Math.floor(clock.seconds/3600)+'h '+Math.floor(clock.seconds%3600/60)+'m '+clock.seconds%60+'s':'Not active'}</p>
    </div>}
    {section===engagementSections[1]&&<div className={'h-40 bg-white rounded-xl p-3 flex '+(e.floating.corner.startsWith('top')?'items-start ':'items-end ')+(e.floating.corner.endsWith('left')?'justify-start':'justify-end')}>
      {contactHref(e.floating)?<span className="rounded-full px-4 inline-flex items-center border bg-white" style={{borderColor:e.floating.color,minHeight:e.floating.size,borderWidth:3}}>{e.floating.label}</span>:<small>Button hidden or destination incomplete</small>}
    </div>}
    {section===engagementSections[2]&&['en','hi'].map(l=><div className="bg-white rounded-xl p-3" key={l}><strong>{l==='en'?'English':'हिन्दी'}</strong>
      {Object.entries(e.text[l]).map(([key,v])=><p key={key}>{textKeys[key]}: {v||'App default'}</p>)}</div>)}
    {section===engagementSections[3]&&e.pages.map((p,i)=><div key={i} className="bg-white rounded-xl p-3"><strong>{p.title||'Untitled page'}</strong><p>{p.enabled?'Visible on publish':'Hidden'} · {p.slug?pagePath(p.slug):'No URL yet'}</p>
      {p.blocks.map((b,j)=><div className="border-t mt-2 pt-2 break-words" key={j}><strong>{b.title||b.type}</strong><p className="whitespace-pre-wrap">{b.body}</p>{b.target&&<small>{b.type}: {b.target}</small>}</div>)}</div>)}
  </div>;
}

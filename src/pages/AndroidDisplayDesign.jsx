import React, { useEffect, useState } from 'react';
import { supabase } from '../supabase';

export const androidSections = {
  categories:'Shop by Category', brands:'Shop by Brand', deals:'Top Deals', bestsellers:'Best Sellers / Store Picks',
  new:'New Arrivals', budget:'Budget Store', recommended:'Recommended', recent:'Recently Viewed',
  all:'All Products', subcategories:'Subcategory sidebar',
};
const kinds = { categories:'category', brands:'brand', subcategories:'subcategory' };
const cardLabels = {product:'Product',brand:'Brand',category:'Category',subcategory:'Subcategory'};
const cardSizes=['Small','Medium','Large'], shapes=['Square','Rounded','Soft','Circle'];
const box='mt-1 block w-full min-w-0 rounded-lg border bg-white p-2';
const noLimit = ['budget','subcategories'];
const object = value => value !== null && typeof value==='object' && !Array.isArray(value);
const colorOK = v => typeof v==='string' && (v==='' || /^#[0-9a-f]{6}$/i.test(v));
const imageOK = v => typeof v==='string' && v.length<=1024 && (v==='' || /^https:\/\/[a-zA-Z0-9.-]+(\/[^\s\\]*)?$/.test(v));
const countOK=max=>v=>Number.isInteger(v)&&v>=0&&v<=max;
const flag=v=>typeof v==='boolean';
const routes=['Home','Categories','Wishlist','Cart','Offers','Orders','Account'];
const navImagesOK=v=>object(v)&&Object.entries(v).every(([key,url])=>routes.includes(key)&&imageOK(url));
const check=(v,rules)=>object(v)&&Object.entries(v).every(([k,x])=>Object.hasOwn(rules,k)&&rules[k](x));
const sectionRules={limit:countOK(50),columns:countOK(5),background:imageOK,color:colorOK};
const cardRules={shape:v=>v===''||shapes.includes(v),size:v=>v===''||cardSizes.includes(v),color:colorOK,showLabel:flag};
export function androidDisplayProblem(d){
  if(d===undefined)return '';
  if(!check(d,{version:v=>v===1,
    sections:v=>object(v)&&Object.entries(v).every(([k,s])=>Object.hasOwn(androidSections,k)&&check(s,sectionRules)),
    cards:v=>object(v)&&Object.entries(v).every(([k,c])=>Object.hasOwn(cardLabels,k)&&check(c,cardRules)),
    header:v=>check(v,{color:colorOK,background:imageOK,logo:imageOK,showLabel:flag}),
    navigation:v=>check(v,{images:navImagesOK,color:colorOK,background:imageOK,ink:colorOK,showLabel:flag}),
  })||d.version!==1)return 'Android display · Check color, HTTPS image, count (1–50) and columns (1–5).';
  return '';
}

const initialCounts={categories:4,brands:12,deals:2,bestsellers:9,new:9,budget:4,recommended:9,recent:9,all:2,subcategories:4};
function Color({label,value,onChange}){
  return <label className="flex items-center gap-2 text-xs">
    <input type="color" value={value||'#ffffff'} onChange={e=>onChange(e.target.value)}/>{label}
    <button type="button" className="underline" onClick={()=>onChange('')}>Use default</button>
  </label>;
}
function Choice({label,value,pick,items}){
  return <label className="block text-xs">{label}<select className={box} value={value??''} onChange={e=>pick(e.target.value)}>
    <option value="">Keep current</option>{items.map(x=><option key={x} value={x}>{x}</option>)}</select></label>;
}
function ShowLabel({label,value,onChange}){
  return <label className="flex gap-2 text-xs"><input type="checkbox" checked={value!==false} onChange={e=>onChange(e.target.checked)}/>{label}</label>;
}

function FindCard({kind,tenant,company,onSelect}){
  const [query,setQuery]=useState(''),[results,setResults]=useState([]),[status,setStatus]=useState('');
  useEffect(()=>{
    let active=true;
    const term=query.trim().replace(/[^\p{L}\p{N} -]/gu,'').slice(0,60);
    if(term.length<2||!tenant||!company)return;
    const timer=setTimeout(async()=>{
      try{
        const table={brand:'brands',category:'categories',subcategory:'subcategories',product:'products'}[kind];
        const {data,error}=await supabase.from(table).select('id,name').eq('tenant_id',tenant).eq('company_code',company).ilike('name','%'+term+'%').limit(12);
        if(active){setResults(error?[]:data||[]);setStatus(error?'Search unavailable. Enter the ID below.':data?.length?'':'No matching cards.');}
      }catch{if(active)setStatus('Search unavailable. Enter the ID below.');}
    },300);
    return()=>{active=false;clearTimeout(timer);};
  },[query,kind,tenant,company]);
  return <div><label className="block text-xs">Find a card by name<input className={box} value={query} onChange={e=>{setQuery(e.target.value);setResults([]);setStatus('');}}/></label>
    {status&&<p role="status" className="text-xs">{status}</p>}
    {results.map(r=><button type="button" key={r.id} className="block w-full rounded border p-2 text-left text-xs" onClick={()=>{onSelect(String(r.id));setQuery('');setResults([]);}}>{r.name} · {r.id}</button>)}
  </div>;
}

export function AndroidDisplayDesign({value,patch,Media,uploadImage,tenant,company}){
  const [section,setSection]=useState('categories'),[kind,setKind]=useState('category');
  const [tab,setTab]=useState('sections'),[id,setId]=useState(''),[entry,setEntry]=useState('');
  const d=value||{version:1};
  const s=d.sections?.[section]||{}, c=d.cards?.[kind]||{}, h=d.header||{}, n=d.navigation||{};
  const write=(key,v)=>patch({...d,version:1,[key]:v});
  const shelf=(key,v)=>write('sections',{...d.sections,[section]:{...s,[key]:v}});
  const card=(key,v)=>write('cards',{...d.cards,[kind]:{...c,[key]:v}});
  const previewKind=tab==='cards'?kind:kinds[section]||'product', previewCard=d.cards?.[previewKind]||{};
  const previewCount=tab==='cards'?4:s.limit||initialCounts[section];
  const previewColumns=tab==='cards'?4:s.columns||4;
  const picture=imageOK(s.background)&&s.background;
  const propLabel=tab==='sections'?androidSections[section]:cardLabels[kind]+' cards';
  return <div className="space-y-4">
    <p className="text-xs text-slate-600">Android only. Save Draft to keep changes; Publish to send them to an app version that supports Android Display.</p>
    <div className="flex flex-wrap gap-2" aria-label="Android display areas">
      {Object.entries({sections:'Sections',cards:'Cards',header:'Header',navigation:'Bottom navigation'}).map(([key,label])=>
        <button key={key} type="button" className="rounded-lg border px-3 py-2 text-xs aria-pressed:bg-slate-100" aria-pressed={tab===key} onClick={()=>setTab(key)}>{label}</button>)}
    </div>
    {tab==='sections'&&<>
      <label className="block text-xs">App section<select className={box} value={section} onChange={e=>setSection(e.target.value)}>
        {Object.entries(androidSections).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
      {!noLimit.includes(section)&&<Choice label="Total cards to show" value={s.limit||''} pick={v=>shelf('limit',Number(v))} items={Array.from({length:50},(_,i)=>i+1)}/>}
      {section!=='subcategories'&&<Choice label="Cards per row" value={s.columns||''} pick={v=>shelf('columns',Number(v))} items={[1,2,3,4,5]}/>}
      <Media key={section} value={s.background||''} label="Full-section background photo" onChange={v=>shelf('background',v)} uploadImage={uploadImage}/>
      <Color label="Section background color" value={s.color} onChange={v=>shelf('color',v)}/>
      <button type="button" className="text-xs underline" onClick={()=>{const next={...d.sections};delete next[section];write('sections',next);}}>Reset this section</button>
    </>}
    {tab==='cards'&&<>
      <label className="block text-xs">Card type<select className={box} value={kind} onChange={e=>{setKind(e.target.value);setId('');setEntry('');}}>
        {Object.entries(cardLabels).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
      <Choice label="Card photo shape" value={c.shape} pick={v=>card('shape',v)} items={shapes}/>
      <Choice label="Photo size" value={c.size} pick={v=>card('size',v)} items={cardSizes}/>
      <Color label="Card color" value={c.color} onChange={v=>card('color',v)}/>
      <Media key={kind+'-default'} label={cardLabels[kind]+' card default image'} value={c.image||''} uploadImage={uploadImage} onChange={v=>card('image',v)}/>
      <p className="text-xs text-slate-600">This image applies to every card of this type. Select a catalog card below to give it a different image.</p>
      <ShowLabel label="Show name under the card" value={c.showLabel} onChange={v=>card('showLabel',v)}/>
      <div className="space-y-2">
        <FindCard kind={kind} tenant={tenant} company={company} onSelect={v=>{setId(v);setEntry(v);}}/>
        <label className="block text-xs">Card ID<input className={box} value={entry} maxLength={80} onChange={e=>setEntry(e.target.value)}/></label>
        <button type="button" className="rounded border px-3 py-2 text-xs" disabled={!/^[a-zA-Z0-9_-]{1,80}$/.test(entry)} onClick={()=>setId(entry)}>Select card</button>
        {Object.keys(c.items||{}).map(k=><button type="button" key={k} className="m-1 underline text-xs" onClick={()=>{setId(k);setEntry(k);}}>{k}</button>)}
        {id&&<><p className="text-xs">Editing card {id}</p>
          <Media key={kind+id} label="Individual card photo" value={c.items?.[id]?.image||''} uploadImage={uploadImage}
            onChange={image=>card('items',{...c.items,[id]:{...c.items?.[id],image}})}/>
          <ShowLabel label="Show this card name" value={c.items?.[id]?.showLabel??c.showLabel}
            onChange={showLabel=>card('items',{...c.items,[id]:{...c.items?.[id],showLabel}})}/>
          <button type="button" className="underline text-xs" onClick={()=>{const next={...c.items};delete next[id];card('items',next);setId('');}}>Reset card</button>
        </>}
      </div>
    </>}
    {tab==='header'&&<>
      <Media value={h.background||''} label="Header background image" onChange={background=>write('header',{...h,background})} uploadImage={uploadImage}/>
      <Media value={h.logo||''} label="App header logo" onChange={logo=>write('header',{...h,logo})} uploadImage={uploadImage}/>
      <Color label="Header background color" value={h.color} onChange={color=>write('header',{...h,color})}/>
      <ShowLabel label="Show store name" value={h.showLabel} onChange={showLabel=>write('header',{...h,showLabel})}/>
    </>}
    {tab==='navigation'&&<>
      <Media value={n.background||''} label="Navigation background image" onChange={background=>write('navigation',{...n,background})} uploadImage={uploadImage}/>
      {routes.map(route=><Media key={route} label={route+' navigation photo'} value={n.images?.[route]||''} uploadImage={uploadImage} onChange={url=>write('navigation',{...n,images:{...n.images,[route]:url}})}/>)}
      <Color label="Navigation background color" value={n.color} onChange={color=>write('navigation',{...n,color})}/>
      <Color label="Navigation icon and text color" value={n.ink} onChange={ink=>write('navigation',{...n,ink})}/>
      <ShowLabel label="Show navigation labels" value={n.showLabel} onChange={showLabel=>write('navigation',{...n,showLabel})}/>
      <p className="text-xs text-slate-600">Use the existing Bottom navigation tool for individual icons, labels, order and visibility.</p>
    </>}
    {(tab==='sections'||tab==='cards')&&<div aria-label="Android section preview" className="space-y-2 rounded-xl border p-3"
      style={{backgroundColor:s.color||'#f3f6fa',backgroundImage:picture?`url(${JSON.stringify(picture)})`:undefined,backgroundSize:'cover',backgroundPosition:'center'}}>
      <strong className="inline-block rounded bg-white px-2 py-1 text-xs">{propLabel} · {previewCount} cards · sample</strong>
      <div className="grid gap-1.5" style={{gridTemplateColumns:`repeat(${previewColumns}, minmax(0,1fr))`}}>
        {Array.from({length:previewCount},(_,i)=><div key={i} className="min-w-0 rounded-lg p-1 text-center text-xs" style={{background:previewCard.color||'#fff'}}>
          <div className="mx-auto grid max-w-full place-items-center bg-slate-100 text-slate-600"
            style={{width:({Small:30,Medium:42,Large:54})[previewCard.size]||40,aspectRatio:1,borderRadius:({Square:0,Rounded:8,Soft:14,Circle:'50%'})[previewCard.shape]??9}}>{tab==='cards'&&((i===0&&c.items?.[id]?.image)||c.image)&&imageOK((i===0&&c.items?.[id]?.image)||c.image)?<img src={(i===0&&c.items?.[id]?.image)||c.image} alt="Card preview" className="h-full w-full object-contain"/>:i+1}</div>
          {previewCard.showLabel!==false&&<span>{cardLabels[previewKind]} {i+1}</span>}
        </div>)}
      </div>
    </div>}
    {tab==='header'&&<div aria-label="Android header preview" className="flex items-center gap-2 rounded-xl border p-3" style={{backgroundColor:h.color,backgroundImage:h.background&&imageOK(h.background)?'url('+JSON.stringify(h.background)+')':undefined,backgroundSize:'cover',backgroundPosition:'center'}}>
      {imageOK(h.logo)&&h.logo?<img className="h-9 max-w-24 object-contain" alt="Store logo" src={h.logo}/>:<span aria-hidden="true">▣</span>}
      {h.showLabel!==false&&<strong>NM Mart</strong>}
    </div>}
    {tab==='navigation'&&<div aria-label="Android navigation preview" className="grid grid-cols-4 rounded-xl border p-2 text-center" style={{backgroundColor:n.color,color:n.ink,backgroundImage:n.background&&imageOK(n.background)?'url('+JSON.stringify(n.background)+')':undefined,backgroundSize:'cover',backgroundPosition:'center'}}>
      {['Home','Categories','Orders','Account'].map((label,i)=><div key={label}><div aria-hidden="true">{imageOK(n.images?.[label])&&n.images?.[label]?<img src={n.images[label]} alt="" className="mx-auto h-6 w-6 object-contain"/>:['⌂','▦','▣','○'][i]}</div>{n.showLabel!==false&&<small>{label}</small>}</div>)}
    </div>}
  </div>;
}

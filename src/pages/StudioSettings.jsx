import React, { useEffect, useState } from 'react';
import { ShoppingBag, Search, Smartphone, Leaf, Apple, Milk } from 'lucide-react';
import { supabase } from '../supabase';

const radii = {Circle:'50%', Rounded:'24%', Square:'0%'};
const shapeGroups = [
  ['brand_shape','Brand',ShoppingBag],
  ['category_shape','Category',Leaf],
  ['subcategory_shape','Subcategory',Apple]
];
const defaultShapes = {brand_shape:'Circle',category_shape:'Rounded',subcategory_shape:'Rounded'};
const defaults = {brand:'#076B58',accent:'#FFD982',font:'System',scale:100,mode:'Light'};
const presets = [['Grove',defaults.brand,defaults.accent],['Ocean','#2045B8','#A7E9F8'],['Berry','#882456','#FFD3B6']];
const fonts = {System:'system-ui',Serif:'Georgia, serif',Rounded:'ui-rounded, "Arial Rounded MT Bold", "Trebuchet MS", sans-serif'};
function ink(hex) {
  const [r,g,b] = hex.slice(1).match(/../g).map(pair=>{
    const x=parseInt(pair,16)/255;
    return x<=0.04045 ? x/12.92 : ((x+0.055)/1.055)**2.4;
  });
  return r*.2126+g*.7152+b*.0722 > .179 ? '#000' : '#fff';
}

function Preview({value:v}) {
  const dark=v.mode==='Dark';
  const brand={background:v.brand,color:ink(v.brand)};
  const accent={background:v.accent,color:ink(v.accent)};
  return <div className="bg-slate-100 rounded-2xl p-4 min-w-0">
    <div className="flex justify-center gap-2 items-center text-xs font-bold mb-3"><Smartphone size={16}/>Live preview · Sample store</div>
    <div className="mx-auto max-w-[268px] rounded-[28px] border-[6px] border-slate-900 shadow-xl overflow-hidden"
      style={{fontFamily:fonts[v.font],fontSize:14*v.scale/100,background:dark?'#121b2a':'white',color:dark?'white':'#172034',overflowWrap:'anywhere'}}>
      <div className="p-4" style={brand}>
        <div className="flex justify-between font-bold items-center">NM Mart <ShoppingBag size={18}/></div>
        <div className="flex gap-2 mt-3 rounded-lg p-2 bg-white text-slate-600 items-center" style={{fontSize:'0.85em'}}><Search size={14}/>Search groceries</div>
      </div>
      {v.enabled && v.notice.trim() && <div style={accent} className="px-3 py-1 text-center">{v.notice}</div>}
      <div className="p-3">
        <div className="rounded-xl p-3 flex justify-between items-center" style={accent}><div><small>WEEKLY PICKS</small><div className="font-bold" style={{fontSize:'1.3em'}}>Fresh finds</div></div><Leaf size={33}/></div>
        <div className="flex flex-wrap justify-around gap-2 mt-4">
          {shapeGroups.map(([key,label,Icon])=>
            <div key={key} className="text-center" style={{fontSize:10}}>
              <div data-preview={key} className="mx-auto grid place-items-center w-11 h-11 mb-1"
                style={{...brand,borderRadius:radii[v[key]]}}><Icon size={22}/></div>
              {label}
            </div>)}
        </div>
        <div className="font-bold my-3">Popular today</div>
        <div className="grid grid-cols-2 gap-2">{[[Apple,'Apples','₹99'],[Milk,'Milk','₹32']].map(([Icon,title,price])=>
          <div key={title} className="border rounded-xl p-2"><Icon className="mx-auto my-3" size={32}/>{title}<br/><strong>{price}</strong><div className="mt-2 rounded-lg text-center p-1" style={brand}>Add</div></div>)}</div>
      </div>
    </div>
  </div>;
}

function validate({data,error}) {
  if (error || data?.version!==1 || !Number.isSafeInteger(data.revision) ||
    ![data.brand,data.accent].every(x=>/^#[0-9a-f]{6}$/i.test(x)) ||
    !shapeGroups.every(([key])=>Object.hasOwn(radii,data[key])) ||
    !Object.keys(fonts).includes(data.font) || ![95,100,110].includes(data.scale) ||
    !['Light','Dark'].includes(data.mode) || typeof data.enabled!=='boolean' || typeof data.notice!=='string')
    throw error || new Error('Invalid settings');
  return data;
}

export default function StudioSettings({tenant,company}) {
  const [saved,setSaved]=useState(null);
  const [v,setValue]=useState(null);
  const [reload,setReload]=useState(0);
  const [busy,setBusy]=useState(true);
  const [status,setStatus]=useState('');
  const dirty=v && Object.keys(v).some(key=>v[key]!==saved[key]);
  const edit=patch=>{setStatus('');setValue({...v,...patch});};
  useEffect(()=>{
    let active=true;
    async function load(){
      setBusy(true);
      setStatus('Loading studio…');
      try {
        const data=validate(await supabase.rpc('read_studio_config',{p_tenant:tenant,p_company:company}));
        if(active){setSaved(data);setValue(data);setStatus('');}
      } catch {
        if(active) setStatus('Studio unavailable. Check your store connection.');
      } finally { if(active) setBusy(false); }
    }
    load();
    return ()=>{ active=false; };
  },[tenant,company,reload]);
  async function save(){
    setBusy(true);
    try {
      const data=validate(await supabase.rpc('save_studio_appearance',{
        p_tenant:tenant,p_company:company,p_revision:v.revision,p_notice:v.notice.trim(),
        p_brand_shape:v.brand_shape,p_category_shape:v.category_shape,p_subcategory_shape:v.subcategory_shape,
        p_enabled:v.enabled,p_brand:v.brand,p_accent:v.accent,p_mode:v.mode,p_font:v.font,p_scale:v.scale
      }));
      setSaved(data);setValue(data);setStatus('Saved to Supabase');
    } catch(error){
      setStatus(error.code==='P0001'?'Settings changed elsewhere. Reload before saving.':'Save unconfirmed. Reload to verify.');
    } finally {setBusy(false);}
  }
  return <section className="border rounded-2xl p-4 text-sm text-slate-800 space-y-4 bg-white">
    <div className="flex flex-wrap justify-between gap-2 items-center">
      <div><h3 className="font-bold text-xl">App Studio</h3><span className="text-slate-500">{company} · Theme & appearance</span></div>
      {v && <span className="rounded-full bg-slate-100 px-3 py-1 text-xs">{dirty?'Unsaved changes':'Revision '+v.revision}</span>}
    </div>
    {v && <div className="grid lg:grid-cols-2 gap-5">
      <fieldset disabled={busy} className="min-w-0 space-y-4">
        <div className="flex flex-wrap gap-2">{presets.map(([name,brand,accent])=>
          <button type="button" key={name} aria-pressed={brand===v.brand && accent===v.accent}
            className="rounded-full border px-3 py-2 flex gap-1 items-center aria-pressed:border-slate-900"
            onClick={()=>edit({brand,accent})}><span className="w-4 h-4 rounded-full" style={{background:brand}}/>{name}</button>)}</div>
        <div className="flex flex-wrap gap-3">{['brand','accent'].map(key=>
          <label key={key} className="capitalize">{key} color
            <span className="flex items-center gap-2 border rounded-lg p-2 font-mono"><input type="color" aria-label={key+' color'} className="w-8" value={v[key]} onChange={e=>edit({[key]:e.target.value.toUpperCase()})}/>{v[key]}</span></label>)}</div>
        <div className="flex flex-wrap gap-2">{Object.entries({mode:['Light','Dark'],font:Object.keys(fonts),scale:[95,100,110]}).map(([key,items])=>
          <label key={key} className="capitalize flex-1">{key}<select className="block border rounded-lg bg-white p-2 w-full" value={v[key]} onChange={e=>edit({[key]:key==='scale'?Number(e.target.value):e.target.value})}>
            {items.map(item=><option key={item} value={item}>{item}{key==='scale'?'%':''}</option>)}</select></label>)}</div>
        <button type="button" className="underline" onClick={()=>edit(defaults)}>Reset theme</button>
        <div className="space-y-3 border-y py-4">
          <div className="flex flex-wrap justify-between gap-2">
            <h4 className="font-bold">Image shapes</h4>
            <button type="button" className="underline text-xs" onClick={()=>edit(defaultShapes)}>Reset shapes</button>
          </div>
          {shapeGroups.map(([key,label])=>
            <fieldset key={key} className="min-w-0">
              <legend className="mb-1 text-xs font-semibold">{label}</legend>
              <div className="flex flex-wrap gap-1">
                {Object.entries(radii).map(([shape,radius])=>
                  <button key={shape} type="button" aria-label={label+' '+shape} aria-pressed={v[key]===shape}
                    onClick={()=>edit({[key]:shape})}
                    className="flex-1 min-w-[62px] flex flex-col items-center gap-1 rounded-lg border py-2 text-xs aria-pressed:border-emerald-700 aria-pressed:bg-emerald-50 aria-pressed:text-emerald-900">
                    <span className="block w-5 h-5 bg-current" style={{borderRadius:radius}}/>{shape}
                  </button>)}
              </div>
            </fieldset>)}
        </div>
        <label className="block"><input type="checkbox"  checked={v.enabled} onChange={e=>edit({enabled:e.target.checked})}/> Show home notice</label>
        <textarea className="border rounded-lg p-2 w-full" aria-label="Public notice" maxLength={160} value={v.notice} placeholder="Public text, even when hidden · 160 characters" onChange={e=>edit({notice:e.target.value})}/>
      </fieldset>
      <Preview value={v}/>
    </div>}
    <div className="flex items-center flex-wrap gap-3">
      {v && <button type="button" className="rounded-lg px-4 py-2 bg-slate-900 text-white disabled:opacity-50" disabled={busy||!dirty||(v.enabled&&!v.notice.trim())} onClick={save}>Save Studio</button>}
      <button type="button" className="underline" disabled={busy} onClick={()=>{if(!dirty||window.confirm('Discard Studio edits and reload?'))setReload(reload+1);}}>Reload</button>
      <span role="status">{status}</span>
    </div>
  </section>;
}

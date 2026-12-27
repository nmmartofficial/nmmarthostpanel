
import React,{useEffect,useState} from 'react';
import {supabase} from '../supabase';
import defaults from './brandShelvesDefaults.json';

const sections=[['featured','Featured brands'],['discover','Discover brands'],['all','All brands']];
const field='w-full min-w-0 rounded-lg border bg-white p-2 text-sm';
const imageOK=url=>typeof url==='string'&&/^https:\/\/[a-zA-Z0-9.-]+(\/\S*)?$/.test(url);
const cardClass='rounded-xl border p-3 space-y-2';

function BrandImage({brand}){
 const img=[brand?.image_url,brand?.logo_url].find(imageOK);
 return img?<img src={img} alt="" loading="lazy" referrerPolicy="no-referrer" className="h-9 w-full object-contain"/>:null;
}

export function BrandShelvesEditor({value,edit,brands=[],Media,uploadImage,loadError=false}){
 const d={...defaults,...value};
 const get=id=>brands.find(b=>String(b.id)===id);
 const move=(key,i,by)=>{
  const next=[...d[key]];
  [next[i],next[i+by]]=[next[i+by],next[i]];
  edit({[key]:next});
 };
 return <div className="space-y-4">
  <p className="rounded-xl bg-blue-50 p-3 text-xs text-slate-700">Prepare the layout here and use Save Draft. The customer website is not connected to this tool yet.</p>
  {loadError&&<p role="alert" className="text-xs text-red-700">Could not load brands. Reload App Studio before choosing new brands.</p>}
  {sections.map(([key,label])=>{
   const idsKey=key+'Ids', titleKey=key+'Title', imageKey=key+'Image', colorKey=key+'Color';
   const ids=d[idsKey]||[];
   const preview=key==='all'?brands.slice(0,4):ids.slice(0,4).map(get).filter(Boolean);
   return <fieldset key={key} className={cardClass}>
    <legend className="px-1 font-bold">{label}</legend>
    {key!=='all'&&<label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={d[key+'Enabled']}
     onChange={e=>edit({[key+'Enabled']:e.target.checked})}/>Show {label.toLowerCase()}</label>}
    <label className="block text-xs">Section title<input className={field} aria-label={label+' title'} maxLength={40} value={d[titleKey]} onChange={e=>edit({[titleKey]:e.target.value})}/></label>
    <label className="flex items-center gap-2 text-xs"><input type="color" aria-label={label+' background'} value={d[colorKey]} onChange={e=>edit({[colorKey]:e.target.value})}/>Section background</label>
    <Media label={label+' image'} value={d[imageKey]} onChange={url=>edit({[imageKey]:url})} uploadImage={uploadImage}/>
    {key!=='all'&&<>
     <label className="block text-xs">Choose brands ({ids.length}/10)
      <select className={field} aria-label={'Add to '+label.toLowerCase()} value="" disabled={ids.length>=10||!brands.length} onChange={e=>{
       const id=e.target.value;if(id&&!ids.includes(id))edit({[idsKey]:[...ids,id]});
      }}>
       <option value="">{brands.length?'Select a brand':'Brands not loaded'}</option>
       {brands.filter(b=>!ids.includes(String(b.id))).map(b=><option key={b.id} value={String(b.id)}>{b.name}</option>)}
      </select>
     </label>
     <ol className="space-y-1">
      {ids.map((id,i)=>{
       const name=get(id)?.name||('Unavailable brand #'+id);
       return <li key={id} className="flex flex-wrap items-center justify-between gap-1 rounded-lg border px-2 py-1 text-xs">
        <span>{i+1}. {name}</span>
        <div className="flex items-center gap-1">
         <button type="button" aria-label={'Move '+name+' up in '+label} disabled={i===0} className="min-h-8 px-2 disabled:opacity-40" onClick={()=>move(idsKey,i,-1)}>↑</button>
         <button type="button" aria-label={'Move '+name+' down in '+label} disabled={i===ids.length-1} className="min-h-8 px-2 disabled:opacity-40" onClick={()=>move(idsKey,i,1)}>↓</button>
         <button type="button" aria-label={'Remove '+name+' from '+label} className="min-h-8 px-2 underline" onClick={()=>edit({[idsKey]:ids.filter(x=>x!==id)})}>Remove</button>
        </div>
       </li>;
      })}
     </ol>
    </>}
    <div aria-label={label+' preview'} className="rounded-lg p-2 text-slate-900" style={{background:d[colorKey]}}>
     <span className="inline-block rounded bg-white px-1.5 py-0.5 text-xs font-bold">{d[titleKey]}</span>
     {imageOK(d[imageKey])&&<img src={d[imageKey]} alt="" referrerPolicy="no-referrer" className="mt-1 max-h-20 w-full object-contain"/>}
     {!!preview.length&&<div className="mt-2 grid grid-cols-4 gap-1">{preview.map(b=>
       <div key={b.id} className="min-w-0 rounded-lg bg-white p-1 text-center text-[10px] [overflow-wrap:anywhere]"><BrandImage brand={b}/>{b.name}</div>
     )}</div>}
     {key!=='all'&&!d[key+'Enabled']&&<p className="mt-1 text-xs">Hidden in layout</p>}
    </div>
   </fieldset>;
  })}
  <button type="button" className="min-h-10 underline" onClick={()=>edit(defaults)}>Reset Brands Page settings</button>
 </div>;
}

export default function BrandShelvesManager({tenant,company,...props}){
 const [result,set]=useState({brands:[],loadError:false});
 useEffect(()=>{
  if(!tenant||!company)return;
  let alive=true;
  set({brands:[],loadError:false});
  (async()=>{
   try{
    const brands=[];
    for(let from=0;from<10000;from+=500){
     const {data,error}=await supabase.from('brands').select('id,name,image_url,logo_url')
      .eq('tenant_id',tenant).eq('company_code',company).eq('is_active',true)
      .order('name').order('id').range(from,from+499);
     if(error)throw error;
     brands.push(...(data||[]));
     if(!data||data.length<500)break;
    }
    if(alive)set({brands,loadError:false});
   }catch{if(alive)set({brands:[],loadError:true});}
  })();
  return()=>{alive=false;};
 },[tenant,company]);
 return <BrandShelvesEditor {...props} {...result}/>;
}

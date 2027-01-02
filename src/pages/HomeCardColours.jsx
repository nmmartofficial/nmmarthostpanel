import React,{useEffect,useState} from 'react';
import {supabase} from '../supabase';
import {resolveHomeAppearance,homeAppearanceProblem} from '../utils/homeAppearance';
import {updateHomeCardColour} from '../utils/homeCardColours';

const pageSize=8;
export default function HomeCardColours({area,appearance,change,tenant,company,onEdit}){
  const [page,setPage]=useState(0),[rows,setRows]=useState([]),[more,setMore]=useState(false);
  const [status,setStatus]=useState(''),[retry,setRetry]=useState(0);
  const [search,setSearch]=useState(''),[term,setTerm]=useState('');
  useEffect(()=>{setPage(0);},[area]);
  useEffect(()=>{
    const timer=setTimeout(()=>{setTerm(search.trim().replace(/[^\p{L}\p{N} &-]/gu,'').slice(0,60));setPage(0);},250);
    return ()=>clearTimeout(timer);
  },[search]);
  useEffect(()=>{
    let active=true;
    if(!tenant||!company)return ()=>{active=false;};
    setStatus('Loading cards…');setRows([]);setMore(false);
    async function load(){
      try{
        let q=supabase.from(area).select('id,name').eq('tenant_id',tenant).eq('company_code',company)
          .or('is_active.is.null,is_active.eq.true').order('id').range(page*pageSize,page*pageSize+pageSize);
        if(term)q=q.ilike('name','%'+term+'%');
        if(area!=='brands')q=q.or('is_deleted.is.null,is_deleted.eq.false');
        const {data,error}=await q;
        if(error)throw error;
        if(active){setRows((data||[]).slice(0,pageSize));setMore((data||[]).length>pageSize);setStatus('');}
      }catch{if(active)setStatus('Cards could not be loaded. Retry.');}
    }
    load();return ()=>{active=false;};
  },[area,tenant,company,page,retry,term]);
  function setColour(id,field,value){
    const next=updateHomeCardColour(appearance,area,id,field,value);
    if(next===appearance)return;
    const error=homeAppearanceProblem(next);
    if(error){setStatus(error);return;}
    setStatus('');change(next);
  }
  return <fieldset className="space-y-2 rounded-xl border bg-slate-50 p-3">
    <legend className="px-1 text-sm font-bold">Individual card colours</legend>
    <p className="text-xs text-slate-600">Set each card separately. Its colour takes priority over row and section colours.</p>
    <input className="w-full rounded-lg border bg-white p-2 text-sm" aria-label="Search cards" placeholder="Search cards by name"
      value={search} onChange={e=>setSearch(e.target.value)}/>
    {status&&<p role="status" className="text-xs">{status}
      {status.includes('Retry')&&<button type="button" className="ml-2 underline" onClick={()=>setRetry(n=>n+1)}>Retry</button>}</p>}
    {!status&&!rows.length&&<p className="text-xs">No cards found.</p>}
    <div className="grid gap-2 sm:grid-cols-2">
      {rows.map(row=>{
        const id=String(row.id), own=appearance?.items?.[area]?.[id]||{};
        const inherited=resolveHomeAppearance(appearance,area);
        return <div key={id} className="space-y-2 rounded-lg border bg-white p-2">
          <strong className="block text-sm">{row.name}</strong>
          {[['color','Background'],['text','Text']].map(([field,label])=><div key={field} className="flex items-center gap-2 text-xs">
            <input type="color" aria-label={row.name+' '+label+' colour'} value={own[field]||inherited[field]||'#ffffff'}
              onChange={e=>setColour(id,field,e.target.value)}/>
            <span>{label} · {own[field]||'Inherit'}</span>
            {own[field]&&<button type="button" className="underline" onClick={()=>setColour(id,field,undefined)}>Reset</button>}
          </div>)}
          <button type="button" className="text-xs underline" onClick={()=>onEdit(id)}>Edit photo &amp; other settings</button>
        </div>;
      })}
    </div>
    <div className="flex items-center gap-3 text-xs">
      <button type="button" disabled={!page} onClick={()=>setPage(p=>p-1)}>Previous</button>
      <span>Page {page+1}</span>
      <button type="button" disabled={!more} onClick={()=>setPage(p=>p+1)}>Next</button>
    </div>
  </fieldset>;
}

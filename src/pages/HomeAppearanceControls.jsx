import React,{useEffect,useRef,useState} from 'react';
import HomeCardColours from './HomeCardColours';
import {homeAreas,itemAreas,homePalettes,applyHomePalette} from '../utils/homeAppearance';
import {supabase} from '../supabase';

const box='mt-1 block w-full min-w-0 rounded-lg border bg-white p-2 text-sm';
const colorFields={color:'Background color',text:'Text color',buttonColor:'Button color',buttonText:'Button text color'};
const selections={fit:['cover','contain'],position:['center','top','bottom','left','right'],buttonShape:['pill','rounded','square']};
const headingAreas=['categories','brands','deals','bestsellers','new','budget','recommended','recent','all','combo'];

export default function HomeAppearanceControls({value,change,Media,uploadImage,tenant,company}){
  const editor=useRef(null);
  const areaSelect=useRef(null);
  const [themeNotice,setThemeNotice]=useState('');
  const a=value||{version:1};
  const [area,setArea]=useState('categories'),[id,setId]=useState(''),[query,setQuery]=useState('');
  const [results,setResults]=useState([]),[searchError,setSearchError]=useState('');
  const [entry,setEntry]=useState('');
  const style=area==='base'?(a.base||{}):id?(a.items?.[area]?.[id]||{}):(a.sections?.[area]||{});
  const update=next=>{
    if(area==='base')change({...a,version:1,base:next});
    else if(id)change({...a,version:1,items:{...a.items,[area]:{...a.items?.[area],[id]:next}}});
    else change({...a,version:1,sections:{...a.sections,[area]:next}});
  };
  const set=(key,v)=>{const next={...style};if(v===undefined)delete next[key];else next[key]=v;update(next);};
  const reset=()=>{
    const next={...a,version:1};
    if(area==='base')delete next.base;
    else if(id){next.items={...a.items,[area]:{...a.items?.[area]}};delete next.items[area][id];setId('');}
    else {next.sections={...a.sections};delete next.sections[area];}
    change(next);
  };
  useEffect(()=>{
    let active=true;setResults([]);setSearchError('');
    const term=query.trim().replace(/[^\p{L}\p{N} -]/gu,'').slice(0,60);
    if(!itemAreas.includes(area)||term.length<2||!tenant||!company)return ()=>{active=false;};
    const timer=setTimeout(async()=>{
      const table={categories:'categories',brands:'brands',subcategories:'subcategories'}[area];
      try{
        const {data,error}=await supabase.from(table).select('id,name').eq('tenant_id',tenant)
          .eq('company_code',company).ilike('name','%'+term+'%').limit(12);
        if(active){setResults(error?[]:data||[]);if(error)setSearchError('Search unavailable. Enter the ID below.');}
      }catch{if(active)setSearchError('Search unavailable.');}
    },300);
    return ()=>{active=false;clearTimeout(timer);};
  },[area,query,tenant,company]);
  const pickArea=v=>{setArea(v);setId('');setEntry('');setQuery('');};
  return <div>
    <div className="space-y-4">
      <p className="text-sm text-slate-600">Set a shared appearance, then override individual sections or catalog cards. Empty settings inherit the shared style.</p>
      <fieldset className="space-y-2 rounded-xl border bg-slate-50 p-3">
        <legend className="px-1 text-sm font-bold">Quick themes</legend>
        <p className="text-xs text-slate-600">Choose a starting palette and see it in the app preview. This changes draft colors across Home sections, including section color overrides. Images, visibility and individual card settings stay in place.</p>
        <div className="grid gap-2 sm:grid-cols-3">
          {Object.entries(homePalettes).map(([key,palette])=><button type="button" key={key}
            className="rounded-lg border bg-white p-2 text-left text-xs font-semibold hover:border-blue-500"
            onClick={()=>{change(applyHomePalette(a,key));setThemeNotice(palette.name+' applied to draft. You can adjust any colour below.');}}>
            <span className="mb-2 flex gap-1" aria-hidden="true">
              {[palette.base.color,palette.sections.header.color,palette.sections.categories.color,palette.base.buttonColor].map((c,i)=>
                <span key={i} className="h-5 flex-1 rounded border" style={{backgroundColor:c}}/>)}
            </span>{palette.name}
          </button>)}
        </div>
        <button type="button" className="rounded-lg border bg-white px-3 py-2 text-xs font-semibold hover:border-blue-500"
          onClick={()=>{setThemeNotice('Manual colours are ready. Current colours are unchanged.');areaSelect.current?.focus();}}>
          Manual colours
        </button>
        <p className="text-xs text-slate-600">Choose an area below to set your own background, text, buttons or individual card colours.</p>
        {themeNotice&&<p role="status" className="text-xs text-slate-700">{themeNotice}</p>}
        <p className="text-xs text-slate-600">Use Save draft or Publish in App Studio to keep your changes. Individual card colors still take priority.</p>
      </fieldset>
      <label className="block text-xs font-bold">Area<select ref={areaSelect} className={box} value={area} onChange={e=>pickArea(e.target.value)}>
        <option value="base">Shared defaults</option>{Object.entries(homeAreas).map(([k,v])=><option key={k} value={k}>{v}</option>)}
      </select></label>
      {['categories','brands'].includes(area)&&<fieldset className="space-y-2 rounded-xl border bg-slate-50 p-3">
        <legend className="px-1 text-sm font-bold">Home {area==='categories'?'category':'brand'} row colours</legend>
        <p className="text-xs text-slate-600">Four equal cards per row. Each row colour applies to the photo and name area. A card's own colour takes priority.</p>
        {(a[area==='categories'?'categoryRows':'brandRows']||[]).map((c,i)=><div key={i} className="flex items-center gap-2 text-xs">
          <input type="color" aria-label={'Row '+(i+1)+' colour'} value={c||'#e5f1ff'}
            onChange={e=>{const key=area==='categories'?'categoryRows':'brandRows';const rows=[...(a[key]||[])];rows[i]=e.target.value;change({...a,[key]:rows});}}/>
          <span>Row {i+1} · {c||'Inherit'}</span>
          <button type="button" className="underline" onClick={()=>{const key=area==='categories'?'categoryRows':'brandRows';const rows=[...(a[key]||[])];rows[i]=null;
            while(rows.length&&rows[rows.length-1]===null)rows.pop();change({...a,[key]:rows});}}>Reset</button>
        </div>)}
        <button type="button" className="rounded border bg-white px-3 py-1 text-xs" disabled={(a[area==='categories'?'categoryRows':'brandRows']||[]).length>=13}
          onClick={()=>{const key=area==='categories'?'categoryRows':'brandRows';change({...a,[key]:[...(a[key]||[]),'#e5f1ff']});}}>Add row colour</button>
      </fieldset>}
      {itemAreas.includes(area)&&<HomeCardColours key={area} area={area} appearance={a} change={change}
        tenant={tenant} company={company} onEdit={id=>{setId(id);setEntry(id);setQuery('');
          requestAnimationFrame(()=>editor.current?.scrollIntoView({block:'nearest',behavior:'smooth'}));}}/>}
      {itemAreas.includes(area)&&<div className="space-y-2 rounded-lg border p-3">
        <label className="block text-xs">Find catalog card<input className={box} value={query} onChange={e=>setQuery(e.target.value)} placeholder="Type a name"/></label>
        {searchError&&<p role="status">{searchError}</p>}
        {results.map(r=><button type="button" className="block text-left text-xs underline" key={r.id}
          onClick={()=>{setId(String(r.id));setEntry(String(r.id));setQuery('');}}>{r.name} · {r.id}</button>)}
        <label className="block text-xs">Card ID<input className={box} value={entry} onChange={e=>setEntry(e.target.value)}/></label>
        <button type="button" className="rounded border px-2 py-1 text-xs" disabled={!/^[1-9][0-9]{0,14}$/.test(entry)}
          onClick={()=>setId(entry)}>Edit card</button>
        <button type="button" className="ml-2 text-xs underline" onClick={()=>setId('')}>Edit section</button>
        {Object.keys(a.items?.[area]||{}).map(k=><button key={k} type="button" className="m-1 text-xs underline" onClick={()=>{setId(k);setEntry(k);}}>#{k}</button>)}
      </div>}
      <strong ref={editor} className="text-sm">{id?'Card #'+id:area==='base'?'Shared defaults':homeAreas[area]}</strong>
      {!id&&headingAreas.includes(area)&&<label className="block text-xs">Section heading
        <input className={box} maxLength={60} value={style.title||''} placeholder={homeAreas[area]}
          onChange={e=>set('title',e.target.value||undefined)}/></label>}
      {!id&&area!=='base'&&<label className="block text-xs">Section spacing
        <select className={box} value={style.spacing||''} onChange={e=>set('spacing',e.target.value||undefined)}>
          <option value="">Inherit</option>{['Compact','Regular','Spacious'].map(v=><option key={v}>{v}</option>)}
        </select></label>}
      {Object.entries(colorFields).map(([k,label])=><div key={k} className="flex items-center gap-2 text-xs">
        <input type="color" aria-label={label} value={style[k]||'#ffffff'} onChange={e=>set(k,e.target.value)}/>
        <span>{label} · {style[k]||'Inherit'}</span><button type="button" className="underline" onClick={()=>set(k,undefined)}>Reset</button>
      </div>)}
      <Media key={area+id} label="Background image" value={style.image||''} uploadImage={uploadImage} onChange={v=>set('image',v)}/>
      <button type="button" className="text-xs underline" onClick={()=>set('image',undefined)}>Inherit background image</button>
      {Object.entries(selections).map(([k,options])=><label key={k} className="block text-xs">{k==='fit'?'Image fit':k==='position'?'Image position':'Button shape'}
        <select className={box} value={style[k]||''} onChange={e=>set(k,e.target.value||undefined)}>
          <option value="">Inherit</option>{options.map(v=><option key={v} value={v}>{v}</option>)}
        </select></label>)}
      <label className="block text-xs">Dark image overlay · {style.shade??'Inherit'}{style.shade!=null&&'%'}
        <input className="w-full" type="range" min="0" max="80" value={style.shade??0} onChange={e=>set('shade',Number(e.target.value))}/>
      </label>
      <button type="button" className="text-xs underline" onClick={()=>set('shade',undefined)}>Inherit overlay</button>
      <label className="block text-xs">Name label<select className={box} value={style.showLabel===undefined?'':String(style.showLabel)}
        onChange={e=>set('showLabel',e.target.value===''?undefined:e.target.value==='true')}>
        <option value="">Inherit</option><option value="true">Show</option><option value="false">Hide</option>
      </select></label>
      <button type="button" className="rounded border px-3 py-2 text-xs" onClick={reset}>Reset this area</button>
    </div>
  </div>;
}

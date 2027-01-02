import React,{useEffect,useState} from 'react';
import {Home,Grid,ShoppingBag,Leaf,Milk,Apple,Package,Tag,Search,MapPin} from 'lucide-react';
import {homeAreas,itemAreas,resolveHomeAppearance,homePalettes,applyHomePalette} from '../utils/homeAppearance';
import {supabase} from '../supabase';

const box='mt-1 block w-full min-w-0 rounded-lg border bg-white p-2 text-sm';
const colorFields={color:'Background color',text:'Text color',buttonColor:'Button color',buttonText:'Button text color'};
const selections={fit:['cover','contain'],position:['center','top','bottom','left','right'],buttonShape:['pill','rounded','square']};
const radius={pill:999,rounded:12,square:2};
const headingAreas=['categories','brands','deals','bestsellers','new','budget','recommended','recent','all','combo'];

function Preview({appearance,area,id}){
  const style=(section,item)=>resolveHomeAppearance(appearance,section,item);
  const paint=s=>({backgroundColor:s.color||'#edf5ff',color:s.text||'#17263c',
    backgroundImage:s.image?'linear-gradient(rgba(0,0,0,'+(s.shade||0)/100+'),rgba(0,0,0,'+(s.shade||0)/100+')), url('+JSON.stringify(s.image)+')':undefined,
    backgroundSize:s.fit||'cover',backgroundPosition:s.position||'center',backgroundRepeat:'no-repeat'});
  const button=s=>({background:s.buttonColor||'#0753ba',color:s.buttonText||'#ffffff',borderRadius:radius[s.buttonShape]||12});
  const categories=[['Fruits',Apple,'#e4f7df'],['Dairy',Milk,'#e1f1ff'],['Baby Care',Package,'#fce6f1'],['Personal Care',Leaf,'#eee6ff'],
    ['Vegetables',Leaf,'#e4f7df'],['Drinks',Milk,'#e1f1ff'],['Snacks',Package,'#fce6f1'],['Spices',ShoppingBag,'#eee6ff']];
  const section=(key,label,children)=>{
    const s=style(key);
    return <div key={key} style={{...paint(s),paddingBlock:s.spacing==='Compact'?4:s.spacing==='Spacious'?18:10}} className={'space-y-2 rounded-xl p-3 '+(area===key?'ring-2 ring-blue-500':'')}>
      <strong className="text-sm">{s.title||label}</strong>{children}</div>;
  };
  const head=style('header'), home=style('home');
  return <div className="rounded-2xl bg-slate-100 p-3 lg:sticky lg:top-2">
    <p className="mb-3 text-center text-xs font-bold">Home appearance preview · sample content</p>
    <div className="mx-auto max-h-[550px] max-w-[270px] overflow-auto rounded-[24px] border-[5px] border-slate-800">
      <div style={paint(head)} className={'space-y-2 p-3 '+(area==='header'?'ring-2 ring-blue-500':'')}>
        <div className="flex items-center justify-between"><strong>NM Mart</strong><ShoppingBag size={18}/></div>
        <div className="flex items-center gap-1 text-xs"><MapPin size={13}/> Set location</div>
        <div className="flex items-center gap-2 rounded-full bg-white p-2 text-xs text-slate-600"><Search size={14}/> Search groceries</div>
      </div>
      <div style={paint(home)} className="space-y-3 p-2">
        {section('hero','Home banner',<div className="h-16 rounded-lg border border-current/20"/> )}
        {section('categories','Shop by Category',<div className="grid grid-cols-4 gap-1">{categories.map(([name,Icon,defaultColor],index)=>{
          const s=style('categories',name==='Fruits'&&area==='categories'?id:undefined);
          const rowColor=appearance?.categoryRows?.[Math.floor(index/4)];
          const cardColor=index===0&&id&&area==='categories'?appearance?.items?.categories?.[id]?.color:undefined;
          return <div key={name} style={{...paint(s),backgroundColor:cardColor||rowColor||s.color||defaultColor}} className="min-w-0 rounded-lg p-1 text-center">
            <div className="grid h-12 place-items-center rounded-md bg-white/75"><Icon size={25}/></div>
            {s.showLabel!==false&&<small>{name==='Fruits'&&area==='categories'&&id?'Card #'+id:name}</small>}</div>;
        })}</div>)}
        {section('brands',homeAreas.brands,<div className="grid grid-cols-4 gap-1">{['Amul','Britannia','Maggi','Tata','Dabur','Parle','Himalaya','Lipton'].map((name,i)=>{
          const s=style('brands',i===0&&area==='brands'?id:undefined);
          return <div key={name} style={{...paint(s),backgroundColor:(i===0&&area==='brands'&&id?appearance?.items?.brands?.[id]?.color:undefined)||appearance?.brandRows?.[Math.floor(i/4)]||s.color||'#e5f1ff'}}
            className="min-w-0 rounded-lg p-1 text-center"><ShoppingBag size={22}/>{s.showLabel!==false&&<small>{name}</small>}</div>;
        })}</div>)}
        {['subcategories'].map(key=>section(key,homeAreas[key],<div style={paint(style(key,area===key?id:undefined))}
          className="rounded-lg border border-current/20 p-2"><ShoppingBag size={24}/>
          {style(key,area===key?id:undefined).showLabel!==false&&<small>{area===key&&id?'Card #'+id:'Sample card'}</small>}</div>))}
        {['promo','deals','bestsellers','combo','new','budget','recommended','recent','all','footer','announcement'].map(key=>section(key,homeAreas[key],<div className="rounded-lg bg-white p-2 text-slate-900">
          <div className="grid h-12 place-items-center rounded bg-slate-50"><Package size={25}/></div>
          <div className="mt-1 flex items-center justify-between text-xs"><strong>Sample product</strong><span style={button(style(key))} className="px-2 py-1">Add +</span></div>
        </div>))}
      </div>
      <div className="flex justify-around bg-white p-2 text-[10px] text-slate-800"><span><Home size={16}/>Home</span><span><Grid size={16}/>Categories</span><span><Tag size={16}/>Offers</span></div>
    </div>
    <p className="mt-2 text-xs text-slate-600">Preview highlights the selected section. Only published settings reach the app.</p>
  </div>;
}

export default function HomeAppearanceControls({value,change,Media,uploadImage,tenant,company}){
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
  return <div className="grid gap-4 lg:grid-cols-2">
    <div className="space-y-4">
      <p className="text-sm text-slate-600">Set a shared appearance, then override individual sections or catalog cards. Empty settings inherit the shared style.</p>
      <fieldset className="space-y-2 rounded-xl border bg-slate-50 p-3">
        <legend className="px-1 text-sm font-bold">Quick themes</legend>
        <p className="text-xs text-slate-600">Choose a starting palette and preview it here. This changes draft colors across Home sections, including section color overrides. Images, visibility and individual card settings stay in place.</p>
        <div className="grid gap-2 sm:grid-cols-3">
          {Object.entries(homePalettes).map(([key,palette])=><button type="button" key={key}
            className="rounded-lg border bg-white p-2 text-left text-xs font-semibold hover:border-blue-500"
            onClick={()=>change(applyHomePalette(a,key))}>
            <span className="mb-2 flex gap-1" aria-hidden="true">
              {[palette.base.color,palette.sections.header.color,palette.sections.categories.color,palette.base.buttonColor].map((c,i)=>
                <span key={i} className="h-5 flex-1 rounded border" style={{backgroundColor:c}}/>)}
            </span>{palette.name}
          </button>)}
        </div>
        <p className="text-xs text-slate-600">Use Save draft or Publish in App Studio to keep your changes. Individual card colors still take priority.</p>
      </fieldset>
      <label className="block text-xs font-bold">Area<select className={box} value={area} onChange={e=>pickArea(e.target.value)}>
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
      <strong className="text-sm">{id?'Card #'+id:area==='base'?'Shared defaults':homeAreas[area]}</strong>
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
    <Preview appearance={a} area={area} id={id}/>
  </div>;
}

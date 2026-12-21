import {useState} from 'react';
import {getStudioPublishIssues,studioImageUrl} from '../utils/studioPublishCheck';
import {StoreHoursPreview} from './StudioStoreHours';

const color=(v,fallback)=>/^#[a-f0-9]{6}$/i.test(v||'')?v:fallback;
const cardRadii={Border:12,Shadow:12,Flat:2};
function Photo({image}){
  const url=studioImageUrl(image);
  const [failed,setFailed]=useState(false);
  return url&&!failed?<img className="w-full max-h-40 object-cover rounded-lg" src={url} alt="Configured banner" loading="lazy" referrerPolicy="no-referrer" onError={()=>setFailed(true)}/>:<div className="bg-slate-100 rounded-lg p-3 text-slate-600 text-sm">{url?'Photo could not load in this preview':'No photo configured'}</div>;
}
export default function StudioPublishCheck({config,issues,dirty=false,revision,draftExists=false}){
  if(!config)return <p className="text-sm text-slate-600">No Studio configuration loaded.</p>;
  const checks=issues??getStudioPublishIssues(config);
  const h=config.home||{},d=config.design||{},e=config.engagement||{},t=config.tools||{};
  const slide=d.bannerOn&&d.slides?.[0];
  const pages=Array.isArray(e.pages)?e.pages.filter(p=>p?.enabled):[];
  const status=dirty?'Unsaved edits':draftExists?'Saved draft':'Published settings';
  const brand=color(config.brand,'#076B58'),accent=color(config.accent,'#FFD982');
  const cols=[1,2,3].includes(h.columns)?h.columns:2;
  const notice=config.enabled&&config.notice&&<div className="rounded p-2 text-slate-950" style={{background:accent}}>{config.notice}</div>;
  return <section className="space-y-4" aria-label="Preview and publish check">
    <div><h3 className="font-bold text-lg">Preview &amp; Publish Check</h3>
      <p className="text-sm text-slate-600">{status}{Number.isInteger(revision)?' · Published revision '+revision:''}</p>
      <p className="text-sm text-slate-600">Admin-only settings preview. It does not verify customer app visibility, link reachability or live prices.</p>
    </div>
    <div className="grid gap-4 xl:grid-cols-2">
      <article className="space-y-3 rounded-xl border bg-white p-3" aria-label="Proposed storefront preview">
        {h.position==='Above'&&notice}
        <div className="rounded-xl p-3 text-white" style={{background:brand}}>
          <p className="font-bold">{h.title||'Store'}</p>
          {h.location&&<p className="text-xs">Location shown</p>}
          {h.search&&<p className="mt-2 rounded bg-white px-2 py-1 text-sm text-slate-600">{h.placeholder||'Search'}</p>}
          {h.cart&&<p className="mt-2 text-xs">Cart shown</p>}
        </div>
        {h.position!=='Above'&&notice}
        {slide&&<div className="space-y-1"><Photo key={slide.image??''} image={slide.image}/><p className="font-semibold">{slide.title}</p><p className="text-xs text-slate-600">Banner preview{d.bannerStart?' · Scheduled in India time':''}</p></div>}
        <div className="grid gap-2" style={{gridTemplateColumns:'repeat('+cols+',minmax(0,1fr))'}} aria-label="Sample product cards">
          {Array.from({length:cols},(_,i)=><div key={i} className="border p-2 text-sm" style={{borderRadius:cardRadii[h.card]||12}}><p>Sample product</p>{h.price&&<p className="text-slate-600">Sample price</p>}{h.button&&<p className="text-xs font-semibold">{h.button}</p>}</div>)}
        </div>
        {h.popup&&<div className="rounded border p-2"><p className="text-xs text-slate-600">Popup preview</p><p className="font-semibold">{h.headline}</p><p>{h.message}</p></div>}
        {(e.flash?.enabled||t.campaign)&&<div className="rounded border p-2"><p className="font-semibold">Offers</p>{t.campaign&&<p>{t.banner}</p>}{e.flash?.enabled&&<><p>{e.flash.title}</p><p className="text-xs text-slate-600">{e.flash.start||'No start'} to {e.flash.end||'No end'} · IST</p></>}</div>}
        {pages.length>0&&<div className="rounded border p-2"><p className="font-semibold">Enabled custom pages</p><ul>{pages.map((p,i)=><li key={p.slug||i}>{p.title} <code className="break-all">/pages/{p.slug}</code></li>)}</ul></div>}
        {config.store_hours?.enabled&&<StoreHoursPreview value={config.store_hours}/>}
      </article>
      <div className="rounded-xl border bg-white p-3">
        <h4 className="font-bold">Configuration checks</h4>
        {checks.length===0?<p className="mt-2 text-sm text-slate-700">No issues found in these checks. Customer visibility is not verified.</p>:<ul className="mt-2 space-y-2">{checks.map((item,i)=><li key={i} className={'rounded p-2 text-sm '+(item.severity==='error'?'bg-red-50 text-red-900':'bg-amber-50 text-amber-900')}><strong>{item.severity==='error'?'Fix before publishing':'Review'} · {item.section}</strong><p>{item.message}</p></li>)}</ul>}
      </div>
    </div>
  </section>;
}

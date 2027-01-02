import './studioWorkspace.css';
import SmartCommerceControls from './SmartCommerceControls';
import BackendServers from './BackendServers';
import RealAppPreview from './RealAppPreview';
import StudioCustomerSync from './StudioCustomerSync';
import CustomerNotificationCenter from './CustomerNotificationCenter';
import StudioStoreHours, {StoreHoursPreview} from './StudioStoreHours';
import StudioPublishCheck from './StudioPublishCheck';
import {storeHoursDefaults,storeHoursProblem} from '../utils/studioStoreHours';
import {getStudioPublishIssues} from '../utils/studioPublishCheck';
import engagementDefaults from './studioEngagement.json';
import { useSearchParams } from 'react-router-dom';
import {EngagementControls,EngagementPreview,engagementSections} from './StudioEngagement';
import {engagementProblem} from '../utils/studioEngagement';
import shoppingDefaults from './studioShopping.json';
import {ShoppingControls,ShoppingPreview,shoppingSections,shoppingProblem} from './ShoppingExperience';
import designDefaults from './studioDesign.json';
import {DesignControls,designSections,designProblem,inWindow,NavPreview,SplashPreview,BannerPreview} from './DesignManagement';
import React, { useEffect, useState } from 'react';
import { ShoppingBag, Search, Smartphone, Leaf, Apple, Milk, ChevronRight } from 'lucide-react';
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

function HomeControls({v,edit,section}) {
  const h=v.home;
  const update=(key,value)=>edit({home:{...h,[key]:value}});
  const field=(key,label,limit)=>(
    <label className="block text-xs">{label}
      <input type="text" className="mt-1 w-full border rounded-lg p-2 text-sm" maxLength={limit}
        value={h[key]} onKeyDown={e=>{if(e.key==='Enter') e.preventDefault();}}
        onChange={e=>update(key,e.target.value)}/>
    </label>);
  const toggle=(key,label)=>(
    <label className="flex items-center gap-2"><input type="checkbox" checked={h[key]}
      onChange={e=>update(key,e.target.checked)}/>{label}</label>);
  const select=(key,label,options)=>(
    <label className="flex flex-wrap items-center justify-between gap-1">{label}
      <select className="p-2 rounded-lg border bg-white" value={h[key]}
        onChange={e=>update(key,typeof h[key]==='number'?Number(e.target.value):e.target.value)}>
        {options.map(x=><option key={x} value={x}>{x}</option>)}
      </select>
    </label>);
  return <>
    {section==='Header' && <div className="space-y-3">
      <h4 className="font-bold">Store header</h4>
      {field('title','Store title',40)}
      {toggle('location','Delivery location')}
      {toggle('cart','Cart icon')}
      {toggle('search','Search bar')}
      {h.search && field('placeholder','Search placeholder',50)}
    </div>}
    {section==='Product cards' && <div className="space-y-3 border-t pt-4">
      <h4 className="font-bold">Home grid & product cards</h4>
      {select('columns','Columns',[1,2,3])}
      {select('spacing','Spacing',['Regular','Compact'])}
      {select('card','Card style',['Border','Flat','Shadow'])}
      {toggle('price','Show prices')}
      {field('button','Add button label',16)}
      <p className="text-xs text-slate-500">Manage section order and visibility in the Home layout tool. It saves separately.</p>
    </div>}
    {section==='Announcement' && <div className="space-y-3 border-t pt-4">
      <h4 className="font-bold">Announcement bar</h4>
      <label className="block"><input type="checkbox" checked={v.enabled} onChange={e=>edit({enabled:e.target.checked})}/> Show home notice</label>
      <textarea className="border rounded-lg p-2 w-full" aria-label="Public notice" maxLength={160} value={v.notice} placeholder="Public notice · 160 characters" onChange={e=>edit({notice:e.target.value})}/>
      {select('position','Header position',['Above','Below'])}
      {select('tone','Color',['Accent','Emergency'])}
      {select('motion','Motion',['Static','Scroll'])}
      {h.motion==='Scroll' && select('speed','Seconds per loop',[8,16,24])}
    </div>}
    {section==='Popup' && <div className="space-y-3 border-t pt-4">
      <h4 className="font-bold">Home popup</h4>
      {toggle('popup','Show popup')}
      {field('headline','Popup title',60)}
      <textarea className="border rounded-lg p-2 w-full" maxLength={300} aria-label="Popup message" placeholder="Popup message · 300 characters" value={h.message} onChange={e=>update('message',e.target.value)}/>
      <p className="text-xs text-slate-500">All saved text is public, even when hidden.</p>
    </div>}
  </>;
}

function Announcement({v,accent}) {
  const [paused,setPaused]=useState(false);
  if(!v.enabled || !v.notice.trim()) return null;
  const scroll=v.home.motion==='Scroll';
  return <div className="flex items-center py-1 text-center" style={v.home.tone==='Emergency'?{background:'#b91c1c',color:'white'}:accent}>
    <div className="flex-1 overflow-hidden">
      <div className={scroll&&!paused?'studio-ticker':''} style={{animationDuration:v.home.speed+'s'}}>{v.notice}</div>
    </div>
    {scroll && <button type="button" className="px-2 text-xs" onClick={()=>setPaused(!paused)}>{paused?'Play':'Pause'}</button>}
  </div>;
}

const groups={
 Marketing:{campaign:'Show campaign',banner:'Offer headline',coupon:'Coupon code',cta:'Action label'},
 Checkout:{checkout:'Accept orders',delivery:'Home delivery',pickup:'Store pickup',minimum:'Minimum order ₹',freeDeliveryThreshold:'Free delivery from ₹',fee:'Delivery fee below threshold ₹',cod:'Cash on delivery',online:'Online payment'},
 Features:{wishlist:'Wishlist',reviews:'Product reviews'},
 Maintenance:{maintenance:'Maintenance mode',message:'Maintenance message',update:'Require app update',build:'Minimum Android build',updateText:'Update message'}
};
const hoursSection='Store Hours & Holiday Manager';
const publishSection='Preview & Publish Check';
const sections=['Choose a tool','Theme','Image shapes','Header','Product cards','Home layout','Announcement','Popup',...Object.keys(groups),'Versions'];

function Options({section,t,shopping,edit}) {
  return <div className="space-y-3">
    <h4 className="font-bold">{section}</h4>
    {Object.entries(groups[section]).map(([key,label])=>{
      if(key==='freeDeliveryThreshold')return <label key={key} className="block text-xs">{label}
        <input className="w-full p-2 mt-1 border rounded-lg text-sm" type="number" min="1" max="1000000" step="1"
          value={shopping.threshold||''} onChange={e=>{const x=e.target.value;if(/^\d*$/.test(x))edit({shopping:{...shopping,threshold:Number(x)}});}}/>
        <span className="text-slate-500">Orders at or above this amount get free delivery.</span>
      </label>;
      const value=t[key];
      if(key==='pickup')return <label key={key} className="flex items-center gap-2"><input type="checkbox" checked={false} disabled/>Store pickup · unavailable</label>;
      const set=x=>edit({tools:{...t,[key]:x}});
      return typeof value==='boolean'?
        <label key={key} className="flex items-center gap-2"><input type="checkbox" checked={value} onChange={e=>set(e.target.checked)}/>{label}</label>:
        <label key={key} className="block text-xs">{label}
          <input className="w-full p-2 mt-1 border rounded-lg text-sm" type="text" inputMode={typeof value==='number'?'numeric':'text'}
            value={value} maxLength={typeof value==='number'?8:120} onKeyDown={e=>{if(e.key==='Enter')e.preventDefault();}}
            onChange={e=>{const x=e.target.value;if(typeof value!=='number')set(x);else if(/^\d*$/.test(x))set(Number(x));}}/>
        </label>;
    })}
    <p className="text-xs text-slate-500">Publish to apply these settings to app checkout. Delivery fee applies below the free-delivery amount. Store pickup is unavailable.</p>
  </div>;
}

function Summary({t,section,brand,shopping}) {
  if(section==='Maintenance') return <div className="space-y-3 p-4">
    <strong>{t.maintenance?'Under maintenance':'Store open'}</strong>
    {t.maintenance && <p>{t.message}</p>}
    {t.update?<div className="rounded-xl p-3" style={brand}>{t.updateText} · Build {t.build}+</div>:<p>No update required</p>}
  </div>;
  if(section==='Checkout') return <div className="p-4 space-y-3">
    <strong>Checkout</strong>
    <p>{[t.delivery&&'Delivery'].filter(Boolean).join(' / ')||'No fulfilment option'}</p>
    <p>Minimum ₹{t.minimum}</p>{t.delivery && <><p>Delivery fee ₹{t.fee}</p><p>Free delivery from ₹{shopping.threshold}</p></>}
    <p>{[t.cod&&'Cash on delivery',t.online&&'Online'].filter(Boolean).join(' / ')||'No payment method'}</p>
    <div style={brand} className="rounded-lg text-center py-2">{t.checkout?'Place order':'Orders paused'}</div>
  </div>;
  return null;
}

function problem(v) {
  if(!v) return '';
  const t=v.tools;
  if(!v.home.title.trim())return 'Header · Enter a store title';
  if(!v.home.button.trim())return 'Product cards · Enter a button label';
  if(v.enabled&&!v.notice.trim())return 'Announcement · Enter a notice';
  if(v.home.popup&&(!v.home.headline.trim()||!v.home.message.trim()))return 'Popup · Enter title and message';
  if(!Number.isSafeInteger(t.minimum)||!Number.isSafeInteger(t.fee)||t.minimum<0||t.fee<0||t.minimum>100000||t.fee>100000)return 'Checkout · Enter valid amounts from 0 to 100000';
  if(!Number.isSafeInteger(v.shopping.threshold)||v.shopping.threshold<1||v.shopping.threshold>1000000)return 'Checkout · Enter a free delivery amount from 1 to 1000000';
  if(t.checkout&&(!t.delivery||!(t.cod||t.online)))return 'Checkout · Choose fulfilment and payment methods';
  if(t.campaign&&(!t.banner.trim()||!t.cta.trim()))return 'Marketing · Enter headline and action';
  if((t.maintenance&&!t.message.trim())||(t.update&&(!t.build||!t.updateText.trim())))return 'Maintenance · Check messages and minimum build';
  return designProblem(v.design)||shoppingProblem(v.shopping)||engagementProblem(v.engagement)||storeHoursProblem(v.store_hours);
}
function Preview({value:v,section,previewLogo}) {
  const h=v.home;
  const [dismissed,setDismissed]=useState(false);
  const [brandingView,setBrandingView]=useState('Icon');
  const compact=h.spacing==='Compact';
  const [now,tick]=useState(Date.now);
  useEffect(()=>{
    const timer=setInterval(()=>tick(Date.now()),15000);
    return ()=>clearInterval(timer);
  },[]);
  const d=v.design;
  const festive=section===designSections[0]||inWindow(d,'fest',now);
  const slider=section===designSections[3]||inWindow(d,'banner',now);
  const color=festive?d.primary:v.brand;
  const highlight=festive?d.accent:v.accent;
  const dark=v.mode==='Dark';
  const brand={background:color,color:ink(color)};
  const accent={background:highlight,color:ink(highlight)};
  if(section==='App Logo & Branding')return <div className="rounded-2xl bg-slate-100 p-4 lg:sticky lg:top-2">
    <p className="mb-3 text-center text-xs font-bold">Branding preview</p>
    <div className="mb-3 flex justify-center gap-2">{['Icon','Splash','Header'].map(view=>
      <button type="button" key={view} className={'rounded-lg border px-3 py-1 '+(brandingView===view?'bg-slate-800 text-white':'bg-white')}
        onClick={()=>setBrandingView(view)}>{view}</button>)}</div>
    <div className="mx-auto grid min-h-[250px] max-w-[250px] place-items-center overflow-hidden rounded-[24px] border-4 border-slate-800"
      style={{background:brandingView==='Splash'?d.background:color}}>
      {brandingView==='Icon'?(d.launcherIcon==='Cart'?
        <svg viewBox="0 0 108 108" className="h-20 w-20 rounded-2xl bg-white" aria-label="Cart icon"><path fill="#0753BA" d="M29 34H38L43 42H79L73 63H43L36 40H29Z M44 70a5 5 0 1 0 10 0a5 5 0 1 0 -10 0 M64 70a5 5 0 1 0 10 0a5 5 0 1 0 -10 0"/><path fill="#FFAA19" d="M45 47H72L70 53H47Z M48 57H68L67 60H49Z"/></svg>:
        <img src="/nm-192.png" alt="Default app icon" className="h-20 w-20 rounded-2xl object-contain"/>):
        brandingView==='Splash'?(previewLogo||d.logo?<img src={previewLogo||d.logo} alt="Splash preview" className="h-48 w-full object-contain"/>:<strong>{h.title}</strong>):
        <div className="flex w-full items-center gap-2 self-start p-3" style={brand}>
          {d.androidDisplay?.header?.showLogo===false?(d.androidDisplay?.header?.showLabel===true&&<strong>{h.title}</strong>):d.androidDisplay?.header?.logo?<img src={d.androidDisplay.header.logo} alt="Header logo" className="object-contain"
            style={{width:d.androidDisplay.header.logoSize||48,height:d.androidDisplay.header.logoSize||48,transform:'translate('+(d.androidDisplay.header.offsetX||0)+'px,'+(d.androidDisplay.header.offsetY||0)+'px)'}}/>:<strong>{h.title}</strong>}
        </div>}
    </div>
    <p className="mt-2 text-center text-xs text-slate-600">Android may crop the icon to the launcher’s shape.</p>
  </div>;
  return <div className="bg-slate-100 rounded-2xl p-4 min-w-0 lg:sticky lg:top-2 self-start w-full">
    <div className="flex justify-center gap-2 items-center text-xs font-bold mb-3"><Smartphone size={16}/>Live preview · Sample store</div>
    {[0,3].map(i=>section===designSections[i]&&<p key={i} className="text-center mb-2 text-xs">
      {inWindow(d,i?'banner':'fest',now)?'Active in this preview':(i?d.bannerOn:d.festOn)?'Outside schedule · Preview only':'Disabled · Preview only'}
    </p>)}
    {section===designSections[2]&&!d.splash&&<p className="text-xs text-center mb-2">Disabled · Preview only</p>}
    <div className="relative mx-auto max-w-[268px] rounded-[28px] border-[6px] border-slate-900 shadow-xl overflow-hidden"
      style={{fontFamily:fonts[v.font],fontSize:14*v.scale/100,background:dark?'#121b2a':'white',color:dark?'white':'#172034',overflowWrap:'anywhere'}}>
      {section===designSections[2]?<SplashPreview d={d} ink={ink} title={h.title} previewLogo={previewLogo}/>:<>
      {h.position==='Above' && <Announcement v={v} accent={accent}/>}
      <div className="p-4" style={brand}>
        <div className="flex justify-between font-bold items-center">{h.title} {h.cart && <ShoppingBag size={18}/>}</div>
        {h.location && <small>Deliver to · Home</small>}
        {h.search && section!==shoppingSections[2] && <div className="flex gap-2 mt-3 rounded-lg p-2 bg-white text-slate-600 items-center" style={{fontSize:'0.85em'}}><Search size={14}/>{h.placeholder}</div>}
      </div>
      {h.position==='Below' && <Announcement v={v} accent={accent}/>}
      {shoppingSections.includes(section)?<ShoppingPreview section={section} v={v} brand={brand} accent={accent} ink={ink}/>:
        ['Checkout','Maintenance'].includes(section)?<Summary section={section} t={v.tools} shopping={v.shopping} brand={brand}/>:<>
      <div className="p-3">
        {festive && <div className="font-bold text-center p-1 mb-2 rounded-lg" style={brand}>{d.festival}</div>}
        {slider && <BannerPreview d={d} accent={accent}/>}
        {v.tools.campaign?<div className="rounded-xl p-3" style={accent}>
          <strong>{v.tools.banner}</strong><p>{v.tools.coupon}</p><span className="inline-block p-1 rounded mt-2" style={brand}>{v.tools.cta}</span>
        </div>:slider?null:section==='Marketing'?<p>Campaign off</p>:
        <div className="rounded-xl p-3 flex justify-between items-center" style={accent}><div><small>WEEKLY PICKS</small><div className="font-bold" style={{fontSize:'1.3em'}}>Fresh finds</div></div><Leaf size={33}/></div>}
        <div className="grid mt-4" style={{gridTemplateColumns:"repeat("+d.columns+", minmax(0,1fr))",gap:d.gap}}>
          {Array.from({length:section===designSections[4]?d.columns*2:3},(_,i)=>shapeGroups[i%3]).map(([key,label,Icon],i)=>
            <div key={i} className="text-center" style={{fontSize:10}}>
              <div data-preview={key} className="mx-auto grid place-items-center aspect-square mb-1"
                style={{...brand,width:"100%",maxWidth:d.size,border:d.border+"px solid "+d.outline,boxShadow:d.shadow?"0 4px 7px #0003":"none",borderRadius:radii[v[key]]}}><Icon size="60%"/></div>
              {label}
            </div>)}
        </div>
        <div className="font-bold my-3">Popular today</div>
        <div className="grid" style={{gridTemplateColumns:'repeat('+h.columns+',minmax(0,1fr))',gap:compact?4:8}}>
          {[[Apple,'Apples','₹99'],[Milk,'Milk','₹32'],[Leaf,'Mint','₹15']].slice(0,h.columns===3?3:2).map(([Icon,title,price])=>
            <div key={title} className="rounded-xl" style={{padding:compact?3:6,border:h.card==='Border'?'1px solid #94a3b8':'none',boxShadow:h.card==='Shadow'?'0 3px 10px #64748b55':'none'}}>
              <Icon className="mx-auto my-2" size={24}/>{title}
              {v.tools.wishlist && <span aria-label="Wishlist"> ♡</span>}
              {v.tools.reviews && <small className="block">★ 4.8</small>}
              {h.price && <strong className="block">{price}</strong>}
              <div className="mt-2 rounded-lg text-center p-1" style={brand}>{h.button}</div>
            </div>)}
        </div>
      </div>
      </>}
      <NavPreview d={d} brand={brand}/>
      </>}
      {(section==='Popup'||section==='Versions') && h.popup && !dismissed && <div className="absolute inset-0 bg-black/50 flex items-center p-3">
        <div className="w-full max-h-full overflow-auto rounded-xl bg-white text-slate-900 p-3">
          <strong>{h.headline}</strong><p className="my-2 whitespace-pre-wrap">{h.message}</p>
          <button type="button" className="rounded-lg p-2 w-full" style={brand} onClick={()=>setDismissed(true)}>Dismiss</button>
        </div>
      </div>}
    </div>
    {(section==='Popup'||section==='Versions') && h.popup && dismissed && <button type="button" className="block mx-auto mt-3 underline" onClick={()=>setDismissed(false)}>Replay popup</button>}
  </div>;
}

function validate({data,error}) {
  if (error || data?.version!==1 || !data.tools || !data.home || !Number.isSafeInteger(data.revision) ||
    ![data.brand,data.accent].every(x=>/^#[0-9a-f]{6}$/i.test(x)) ||
    !shapeGroups.every(([key])=>Object.hasOwn(radii,data[key])) ||
    !Object.keys(fonts).includes(data.font) || ![95,100,110].includes(data.scale) ||
    !['Light','Dark'].includes(data.mode) || typeof data.enabled!=='boolean' || typeof data.notice!=='string')
    throw error || new Error('Invalid settings');
  return data;
}

export default function StudioSettings({tenant,company,children,uploadImage}) {
  const [searchParams] = useSearchParams();
  const [section,select]=useState(() => searchParams.get('studio') === 'flash-sale' ? 'Flash Sale' : sections[0]);
  const [layoutPreview,setLayoutPreview]=useState(null);
  const [space,setSpace]=useState(null);
  const [previewLogo,setPreviewLogo]=useState("");
  useEffect(()=>{setPreviewLogo("");},[section]);
  const [saved,setSaved]=useState(null);
  const [v,setValue]=useState(null);
  const [reload,setReload]=useState(0);
  const [busy,setBusy]=useState(true);
  const [status,setStatus]=useState('');
  const invalid=problem(v);
  const dirty=Boolean(v && JSON.stringify(v)!==JSON.stringify(saved));
  const reviewIssues=v ? getStudioPublishIssues(v) : [];
  const reviewBlocker=reviewIssues.find(issue=>issue.severity==='error');
  const issues=invalid ? [{severity:'error',section:'Studio validation',message:invalid},...reviewIssues] : reviewIssues;
  const edit=patch=>{setStatus('');setValue({...v,...patch});};
  const notificationCenter=section==='Customer Notification Center';
  const needsEngagement=notificationCenter || engagementSections.includes(section);
  const engagementReady=Boolean(space?.live?.engagement);
  const hoursReady=Boolean(space?.live?.store_hours);
  const active=section!==sections[0] && section!=='Home layout' && section!=='Smart Commerce Tools' && section!=='Backend servers' && !notificationCenter &&
    (!needsEngagement || engagementReady) && (section!==hoursSection || hoursReady);
  const hydrate=(source,live)=>({...source,design:source.design||designDefaults,shopping:source.shopping||shoppingDefaults,
    engagement:source.engagement||engagementDefaults,store_hours:source.store_hours||live?.store_hours||storeHoursDefaults});
  function accept({data,error},message){
    if(error) throw error;
    const source=data.draft||data.live;
    const value=validate({data:hydrate(source,data.live)});
    setSpace(data);setSaved(value);setValue(value);setStatus(message);
  }
  useEffect(()=>{
    let active=true;
    async function load(){
      setBusy(true);
      setStatus('Loading studio…');
      try {
        const result=await supabase.rpc('studio_workspace',{p_tenant:tenant,p_company:company});
        if(active)accept(result,'');
      } catch {
        if(active)setStatus('Studio unavailable. Check admin access and reload.');
      } finally {if(active)setBusy(false);}
    }
    load();
    return ()=>{active=false;};
  },[tenant,company,reload]);
  async function save(action){
    if(action==='publish' && (invalid||reviewBlocker)){
      select(publishSection);
      setStatus('Fix the publish checks before publishing.');
      return;
    }
    if(action!=='draft'&&!window.confirm(action==='publish'?
      'Publish all Studio changes for '+company+' and clear the shared draft?':'Discard the shared draft and local changes?'))return;
    setBusy(true);
    try {
      const config={...v};
      if(!engagementReady)delete config.engagement;
      if(!hoursReady)delete config.store_hours;
      const result=await supabase.rpc('studio_workspace',{p_tenant:tenant,p_company:company,
        p_action:action,p_seq:space.seq,p_revision:space.live.revision,p_config:action==='discard'?null:config});
      accept(result,{draft:'Draft saved',publish:'Published to Supabase',discard:'Draft discarded'}[action]);
    }catch(error){
      setStatus(error.code==='P0001'?'Changed elsewhere. Reload before saving.':'Save unconfirmed. Reload to verify.');
    }finally{setBusy(false);}
  }
  return <section className="studio-workspace rounded-xl border bg-white text-sm text-slate-800">
    <div className="studio-toolbar flex shrink-0 flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap items-baseline gap-x-2"><h3 className="text-base font-bold">App Studio</h3><span className="text-xs text-slate-500">{company} · Store settings</span></div>
      {v && <span className="studio-revision rounded-full bg-slate-100 px-2 py-1 text-xs">Live v{space.live.revision}{space.draft?' · Shared draft':''}{dirty?' · Unsaved':''}</span>}
    </div>
    <div className="studio-layout">
      <nav aria-label="Studio tools" className="studio-tools rounded-xl border border-slate-200 bg-slate-50">
        <h4 className="shrink-0 border-b border-slate-200 px-3 py-1.5 font-bold text-slate-900">Tools</h4>
        <div className="studio-tool-list">
          {[
            [['Design management', designSections], ['Store operations & publishing',[hoursSection,publishSection,'Backend servers']]],
            [['Shopping experience', [...shoppingSections,'Smart Commerce Tools']], ['Customer experience', [...engagementSections,'Customer Notification Center']]],
            [['App Studio', sections.slice(1)]],
          ].map((column,index)=><div key={index} className="studio-tool-column">
          {column.map(([label, tools])=><div key={label}>
            <h5 className="studio-tool-group text-xs font-semibold text-slate-500">{label}</h5>
            <ul>
              {tools.map(name=><li key={name}>
                <button type="button" disabled={busy} aria-current={section===name?'true':undefined}
                  title={name} onClick={()=>select(name)}
                  className={`studio-tool-button flex w-full items-center justify-between gap-1 rounded-md text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-700 disabled:opacity-60 ${section===name?'bg-blue-700 font-semibold text-white focus-visible:outline-offset-2':'text-slate-800 hover:bg-slate-200'}`}>
                  <span className="studio-tool-name">{name}</span>{section===name&&<ChevronRight size={15} className="shrink-0" aria-hidden="true"/>}
                </button>
              </li>)}
            </ul>
          </div>)}
          </div>)}
        </div>
      </nav>
      <section aria-label="Selected tool details" className="studio-details rounded-xl border border-slate-200">
        <div className="studio-details-title">
        {section===sections[0] ? <div className="rounded-lg bg-slate-50 p-5">
          <h4 className="text-base font-bold">Choose a tool</h4>
          <p className="mt-1 text-slate-600">Select a tool from the list to open its settings here.</p>
        </div> : <h4 className="border-b border-slate-200 pb-2 text-base font-bold text-slate-900">{section}</h4>}
        </div>
        <div className="studio-details-body">
        <div className={section==='Home layout'?'studio-tool-editor':'hidden'}>
          <div className="studio-tool-fields min-w-0">
            {React.isValidElement(children)?React.cloneElement(children,{onPreviewLayout:setLayoutPreview}):children}
          </div>
          {section==='Home layout'&&v&&<RealAppPreview config={v} section={section} layout={layoutPreview}/>}
        </div>
        {needsEngagement&&!engagementReady&&!busy&&<p className="rounded-xl border bg-slate-50 p-3">Not connected yet. This tool needs an AppHost database update before it can save or send anything.</p>}
        {section==='Smart Commerce Tools'&&<SmartCommerceControls key={tenant+':'+company} tenant={tenant} company={company}/>}
        {section==='Backend servers'&&<BackendServers/>}
        {notificationCenter&&engagementReady&&<CustomerNotificationCenter key={tenant+':'+company} tenant={tenant} company={company}/>}
        {section===hoursSection&&!hoursReady&&!busy&&<p className="rounded-xl border bg-slate-50 p-3">Store hours are not connected to this backend yet.</p>}
        {v&&section===publishSection&&<>
          <StudioPublishCheck config={v} issues={issues} dirty={dirty} revision={space.live.revision} draftExists={Boolean(space.draft)} />
          <StudioCustomerSync key={JSON.stringify([tenant,company,space.live.revision,reload])} tenant={tenant} company={company} published={space.live} />
        </>}
        {v && active && section!==publishSection && <div className="studio-tool-editor">
          {section==='Home appearance'&&<nav aria-label="Related design tools" className="flex flex-wrap gap-2">
            {['Product cards','Product badges','Android display','Home layout','Versions'].map(name=>
              <button key={name} type="button" className="rounded-lg border px-2 py-1 text-xs text-blue-800"
                onClick={()=>select(name)}>{name}</button>)}
          </nav>}
          <fieldset disabled={busy} data-studio-section={section} className="studio-tool-fields min-w-0 space-y-3">
            {section==='Theme' && <>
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
            </>}
            {section==='Image shapes' &&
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
            }
            {section===hoursSection&&<StudioStoreHours value={v.store_hours} onChange={store_hours=>edit({store_hours})}/>}
            {shoppingSections.includes(section)&&<ShoppingControls section={section} v={v} edit={edit}/>}
            {designSections.includes(section)&&<DesignControls key={section} onLogoPreview={setPreviewLogo} section={section} d={v.design} edit={edit} tenant={tenant} company={company} uploadImage={uploadImage && (async (...args)=>{setBusy(true);try{return await uploadImage(...args);}finally{setBusy(false);}})}/>}
            {engagementSections.includes(section)&&<EngagementControls key={section} section={section} e={v.engagement} edit={edit} tenant={tenant} company={company}/>}
            <HomeControls v={v} edit={edit} section={section}/>
            {groups[section] && <Options section={section} t={v.tools} shopping={v.shopping} edit={edit}/>}
            {section==='Versions' && <div className="space-y-3">
              <h4 className="font-bold">Version history</h4>
              <p>Preview a snapshot, then Publish to restore it as a new revision. Home layout saves separately.</p>
              {[space.live,...space.history.map(row=>row.config)].map(item=>
                <button type="button" key={item.revision} className="w-full text-left border rounded-xl p-3" onClick={()=>{
                  if(dirty&&!window.confirm('Replace unsaved edits with this preview?'))return;
                  setValue(hydrate(item,space.live));setStatus('Previewing revision '+item.revision);
                }}>Preview revision {item.revision} {item===space.live?'· Live':''} · {item.home.title}</button>)}
              <p className="text-xs">Last 30 previous releases. Switch tools to inspect individual settings.</p>
              <p>{v.tools.maintenance?'Maintenance':'Open'} · {v.tools.checkout?'Orders enabled':'Orders paused'} · Minimum ₹{v.tools.minimum} · Delivery ₹{v.tools.fee}</p>
            </div>}
          </fieldset>
          <RealAppPreview config={v} section={section}/>
        </div>}
        </div>
        <div className="studio-details-footer">
        {active && v && <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="studio-secondary rounded-lg px-4 py-2 border disabled:opacity-50" disabled={busy||!dirty||!!invalid} onClick={()=>save('draft')}>Save draft</button>
          {section!==publishSection && <button type="button" className="studio-secondary rounded-lg px-4 py-2 border" disabled={busy} onClick={()=>select(publishSection)}>Review publish</button>}
          <button type="button" className="studio-publish rounded-lg px-4 py-2 bg-slate-900 text-white disabled:opacity-50" disabled={busy||(!dirty&&!space.draft)||!!invalid||!!reviewBlocker} onClick={()=>save('publish')}>Publish</button>
          {space.draft && <button type="button" className="underline" disabled={busy} onClick={()=>save('discard')}>Discard draft</button>}
        </div>}
        <div className="flex flex-wrap gap-3 text-xs">
          <span role="status">{invalid||status}</span>
          {(active||!v) && <button type="button" className="underline" disabled={busy} onClick={()=>{if(!dirty||window.confirm('Discard local edits?'))setReload(reload+1);}}>Reload</button>}
        </div>
        </div>
      </section>
    </div>
  </section>;
}

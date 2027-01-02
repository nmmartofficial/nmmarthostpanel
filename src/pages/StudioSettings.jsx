import {selectedStudioConfig} from '../utils/studioPublishChanges.js';
import './studioWorkspace.css';
import SmartCommerceControls from './SmartCommerceControls';
import BackendServers from './BackendServers';
import DefaultImageShapes from './DefaultImageShapes';
import {studioToolDestination,visibleStudioTools} from '../utils/studioToolNavigation';
import RealAppPreview from './RealAppPreview';
import StudioCustomerSync from './StudioCustomerSync';
import CustomerNotificationCenter from './CustomerNotificationCenter';
import StudioStoreHours from './StudioStoreHours';
import StudioPublishCheck from './StudioPublishCheck';
import {storeHoursDefaults,storeHoursProblem} from '../utils/studioStoreHours';
import {getStudioPublishIssues} from '../utils/studioPublishCheck';
import engagementDefaults from './studioEngagement.json';
import { useSearchParams } from 'react-router-dom';
import {EngagementControls,engagementSections} from './StudioEngagement';
import {engagementProblem} from '../utils/studioEngagement';
import shoppingDefaults from './studioShopping.json';
import {ShoppingControls,shoppingSections,shoppingProblem} from './ShoppingExperience';
import designDefaults from './studioDesign.json';
import {DesignControls,designSections,designProblem} from './DesignManagement';
import React, { useEffect, useRef, useState } from 'react';
import { ShoppingBag, Leaf, Apple, ChevronRight, ArrowLeft, Search, LayoutGrid, Eye } from 'lucide-react';
import { supabase } from '../supabase';
import {loadStudioWorkspace,rememberStudioWorkspace,forgetStudioWorkspace} from '../utils/studioWorkspaceCache';
import {studioSaveError} from '../utils/studioSaveError';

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

const groups={
 Marketing:{campaign:'Show campaign',banner:'Offer headline',coupon:'Coupon code',cta:'Action label'},
 Checkout:{checkout:'Accept orders',delivery:'Home delivery',pickup:'Store pickup',minimum:'Minimum order ₹',freeDeliveryThreshold:'Free delivery from ₹',fee:'Delivery fee below threshold ₹',cod:'Cash on delivery',online:'Online payment'},
 Features:{wishlist:'Wishlist',reviews:'Product reviews'},
 Maintenance:{maintenance:'Maintenance mode',message:'Maintenance message',update:'Require app update',build:'Minimum Android build',updateText:'Update message'}
};
const hoursSection='Store Hours & Holiday Manager';
const publishSection='Preview & Publish Check';
const sections=['Choose a tool','Theme','Header','Product cards','Home layout','Announcement','Popup',...Object.keys(groups),'Versions'];


const toolColumns=[
  [['Design management', designSections.filter(name=>name!=='Home artwork')], ['Store operations & publishing',[hoursSection,publishSection,'Backend servers']]],
  [['Shopping experience', [...shoppingSections,'Smart Commerce Tools']], ['Customer experience', [...engagementSections,'Customer Notification Center']]],
  [['App Studio', sections.slice(1)]],
];
const toolGroups=toolColumns.flat().map(([label,names])=>[label,visibleStudioTools(names)]);
const mobileToolNames=toolGroups.flatMap(([,names])=>names);
const mobileQuickTools=['Banner manager','Android display','Home layout','Announcement'];

function MobileStudioTools({query,onQuery,onSelect}) {
  const words=query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const results=words.length ? toolGroups.flatMap(([group,names])=>names.filter(name=>
    words.every(word=>(name+' '+group).toLowerCase().includes(word)))) : [];
  const shortcuts=(names)=><ul>{names.map(name=><li key={name}><button type="button" onClick={()=>onSelect(name)}>
    <span>{name}</span><ChevronRight size={17} aria-hidden="true"/>
  </button></li>)}</ul>;
  return <nav className="studio-mobile-directory" aria-label="Mobile Studio tools">
    <div className="studio-mobile-intro">
      <LayoutGrid size={21} aria-hidden="true"/>
      <div><h4 tabIndex={-1}>Studio tools</h4><p>{mobileToolNames.length} tools for your customer storefront</p></div>
    </div>
    <label className="studio-mobile-search">
      <Search size={19} aria-hidden="true"/>
      <input type="search" aria-label="Find a Studio tool" placeholder="Find a tool" value={query} onChange={e=>onQuery(e.target.value)}/>
    </label>
    {words.length>0?<section aria-label="Search results">
      <h5 role="status">{results.length ? results.length+' matching tools' : 'No matching tools'}</h5>
      {shortcuts(results)}
    </section>:<>
      <section aria-label="Quick access"><h5>Quick access</h5>{shortcuts(mobileQuickTools)}</section>
      <div className="studio-mobile-groups">{toolGroups.map(([label,names])=><details key={label}>
        <summary><span>{label}</span><small>{names.length}</small><ChevronRight size={17} aria-hidden="true"/></summary>
        {shortcuts(names)}
      </details>)}</div>
    </>}
  </nav>;
}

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
  const [section,setSection]=useState(() => searchParams.get('studio') === 'flash-sale' ? 'Flash Sale' : 'Theme');
  const [displayFocus,setDisplayFocus]=useState(null);
  const [mobileEditing,setMobileEditing]=useState(()=>searchParams.get('studio')==='flash-sale');
  const [mobileQuery,setMobileQuery]=useState('');
  const [mobilePreview,setMobilePreview]=useState(false);
  const mobileHeading=useRef(null);
  const editorBody=useRef(null);
  const mobileScroll=useRef(null);
  useEffect(()=>{
    if(searchParams.get('studio')!=='flash-sale'||!window.matchMedia('(max-width: 767px)').matches)return;
    const frame=requestAnimationFrame(()=>mobileHeading.current?.closest('.studio-mobile-editor-header')?.scrollIntoView({block:'start'}));
    return ()=>cancelAnimationFrame(frame);
  },[searchParams]);
  const select=name=>{
    const destination=studioToolDestination(name);
    setDisplayFocus(destination.focus);setSection(destination.section);
    setMobileEditing(true);setMobilePreview(false);
    if(window.matchMedia('(max-width: 767px)').matches) requestAnimationFrame(()=>{
      mobileHeading.current?.closest('.studio-mobile-editor-header')?.scrollIntoView({block:'start'});
      mobileHeading.current?.focus({preventScroll:true});
    });
  };
  const [layoutPreview,setLayoutPreview]=useState(null);
  const [space,setSpace]=useState(null);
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
        const result=await loadStudioWorkspace(supabase,tenant,company);
        if(active)accept(result,'');
      } catch {
        if(active)setStatus('Studio unavailable. Check admin access and reload.');
      } finally {if(active)setBusy(false);}
    }
    load();
    return ()=>{active=false;};
  },[tenant,company,reload]);
  function previewRevision(item){
    if(dirty&&!window.confirm('Replace unsaved edits with this preview?'))return;
    setValue(hydrate(item,space.live));
    setStatus('Previewing revision '+item.revision+'; not published');
  }
  async function publishSelected(ids){
    const next=selectedStudioConfig(hydrate(space.live,space.live),v,ids);
    if(!next)return false;
    if(invalid||problem(next)||getStudioPublishIssues(next).some(issue=>issue.severity==='error')){
      setStatus('Fix the configuration checks before publishing selected changes.');
      return false;
    }
    if(!window.confirm('Publish only the selected changes for '+company+' and keep the rest as a shared draft?'))return false;
    setBusy(true);
    try{
      const pending={...v};
      if(!engagementReady){delete pending.engagement;delete next.engagement;}
      if(!hoursReady){delete pending.store_hours;delete next.store_hours;}
      const result=await supabase.rpc('studio_publish_selected',{p_tenant:tenant,p_company:company,
        p_revision:space.live.revision,p_seq:space.seq,p_selected_config:next,p_remaining_draft:pending});
      accept(result,'Selected changes published; remaining changes saved as draft.');
      rememberStudioWorkspace(tenant,company,result.data);
      return true;
    }catch(error){
      setStatus(studioSaveError(error));
      return false;
    }finally{setBusy(false);}
  }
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
      rememberStudioWorkspace(tenant,company,result.data);
    }catch(error){
      setStatus(studioSaveError(error));
    }finally{setBusy(false);}
  }
  return <section data-mobile-studio={mobileEditing?'editor':'tools'} data-mobile-preview={mobilePreview?'shown':'hidden'} className="studio-workspace rounded-xl border bg-white text-sm text-slate-800">
    <div className="studio-toolbar flex shrink-0 flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap items-baseline gap-x-2"><h3 className="text-base font-bold">App Studio</h3><span className="text-xs text-slate-500">{company} · Store settings</span></div>
      {v && <span className="studio-revision rounded-full bg-slate-100 px-2 py-1 text-xs">Live v{space.live.revision}{space.draft?' · Shared draft':''}{dirty?' · Unsaved':''}</span>}
    </div>
    <div className="studio-layout" ref={mobileScroll}>
      <MobileStudioTools query={mobileQuery} onQuery={setMobileQuery} onSelect={select}/>
      <nav aria-label="Studio tools" className="studio-tools rounded-xl border border-slate-200 bg-slate-50">
        <h4 className="shrink-0 border-b border-slate-200 px-3 py-1.5 font-bold text-slate-900">Tools</h4>
        <div className="studio-tool-list">
          {toolColumns.map((column,index)=><div key={index} className="studio-tool-column">
          {column.map(([label, tools])=><div key={label}>
            <h5 className="studio-tool-group text-xs font-semibold text-slate-500">{label}</h5>
            <ul>
              {visibleStudioTools(tools).map(name=><li key={name}>
                <button type="button" aria-current={section===name?'true':undefined}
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
        <div className="studio-mobile-editor-header">
          <button type="button" onClick={()=>{
            mobileScroll.current?.scrollTo({top:0});
            mobileScroll.current?.querySelector('.studio-mobile-intro h4')?.focus({preventScroll:true});
          }}><ArrowLeft size={18} aria-hidden="true"/> All tools</button>
          <h4 ref={mobileHeading} tabIndex={-1}>{section===publishSection?'Publish Center':section}</h4>
          {v && (section==='Home layout' || (active && section!==publishSection)) &&
            <button type="button" className="studio-mobile-preview-toggle" aria-pressed={mobilePreview}
              onClick={()=>{
                setMobilePreview(!mobilePreview);
                if(!mobilePreview) requestAnimationFrame(()=>editorBody.current?.querySelector('.studio-tool-editor:not(.hidden)>.studio-app-preview')?.scrollIntoView({block:'nearest'}));
              }}><Eye size={17} aria-hidden="true"/>{mobilePreview?'Hide preview':'Preview'}</button>}
        </div>
        <div className="studio-details-title">
        {section===sections[0] ? <div className="rounded-lg bg-slate-50 p-5">
          <h4 className="text-base font-bold">Choose a tool</h4>
          <p className="mt-1 text-slate-600">Select a tool from the list to open its settings here.</p>
        </div> : <h4 className="border-b border-slate-200 pb-2 text-base font-bold text-slate-900">{section}</h4>}
        </div>
        <div className="studio-details-body" ref={editorBody}>
        {!v&&<p role="status" className="rounded-lg bg-slate-50 p-3 text-sm text-slate-600">
          {busy?'Opening tool settings…':status||'Tool settings are unavailable. Use Reload to retry.'}
        </p>}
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
          <StudioPublishCheck config={v} issues={issues} dirty={dirty} revision={space.live.revision} draftExists={Boolean(space.draft)} live={hydrate(space.live,space.live)} history={space.history.map(row=>row.config).filter(Boolean)} onPreviewVersion={previewRevision} busy={busy} onPublishSelected={publishSelected} onOpenTool={select} />
          <StudioCustomerSync key={JSON.stringify([tenant,company,space.live.revision,reload])} tenant={tenant} company={company} published={space.live} />
        </>}
        {v && active && section!==publishSection && <div className="studio-tool-editor">
          {section==='Home appearance'&&<nav aria-label="Related design tools" className="flex flex-wrap gap-2">
            {['Android display','Home artwork','Image shapes','Android cards','Android header','Product cards','Product badges','Home layout','Versions'].map(name=>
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
            {section===hoursSection&&<StudioStoreHours value={v.store_hours} onChange={store_hours=>edit({store_hours})}/>}
            {shoppingSections.includes(section)&&<ShoppingControls section={section} v={v} edit={edit}/>}
            {designSections.includes(section)&&<DesignControls key={section+JSON.stringify(displayFocus)} displayFocus={displayFocus} defaultShapes={<DefaultImageShapes value={v} onChange={edit}/>} onOpenTool={select} section={section} d={v.design} edit={edit} tenant={tenant} company={company} uploadImage={uploadImage && (async (...args)=>{setBusy(true);try{return await uploadImage(...args);}finally{setBusy(false);}})}/>}
            {engagementSections.includes(section)&&<EngagementControls key={section} section={section} e={v.engagement} edit={edit} tenant={tenant} company={company}/>}
            <HomeControls v={v} edit={edit} section={section}/>
            {groups[section] && <Options section={section} t={v.tools} shopping={v.shopping} edit={edit}/>}
            {section==='Versions' && <div className="space-y-3">
              <h4 className="font-bold">Version history</h4>
              <p>Preview a snapshot, then Publish to restore it as a new revision. Home layout saves separately.</p>
              {[space.live,...space.history.map(row=>row.config)].map(item=>
                <button type="button" key={item.revision} className="w-full text-left border rounded-xl p-3" onClick={()=>previewRevision(item)}>Preview revision {item.revision} {item===space.live?'· Live':''} · {item.home.title}</button>)}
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
          <button type="button" className="studio-publish rounded-lg px-4 py-2 bg-slate-900 text-white disabled:opacity-50" disabled={busy||(!dirty&&!space.draft)||!!invalid||!!reviewBlocker} onClick={()=>save('publish')}>{section===publishSection?'Publish all changes':'Publish'}</button>
          {space.draft && <button type="button" className="underline" disabled={busy} onClick={()=>save('discard')}>Discard draft</button>}
        </div>}
        <div className="flex flex-wrap gap-3 text-xs">
          <span role="status">{invalid||status}</span>
          {(active||!v) && <button type="button" className="underline" disabled={busy} onClick={()=>{if(!dirty||window.confirm('Discard local edits?')){forgetStudioWorkspace(tenant,company);setReload(reload+1);}}}>Reload</button>}
        </div>
        </div>
      </section>
    </div>
  </section>;
}

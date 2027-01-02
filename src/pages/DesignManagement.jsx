import React,{useEffect,useState} from 'react';
import {Home,Grid,Heart,ShoppingBag,Star,ShoppingCart,User,Tag,ArrowUp,ArrowDown} from 'lucide-react';
import defaults from './studioDesign.json';
import BrandShelvesManager from './BrandShelvesManager';
import brandShelvesDefaults from './brandShelvesDefaults.json';
import WebsiteCardDesign from './WebsiteCardDesign';
import {AndroidDisplayDesign,androidDisplayProblem} from './AndroidDisplayDesign';
import HomeAppearanceControls from './HomeAppearanceControls';
import {homeAppearanceProblem} from '../utils/homeAppearance';

export const designSections=['Festival theme','Bottom navigation','Splash screen','Banner manager','Advanced images','Brands Page','Android display','Home artwork','App Logo & Branding','Home appearance'];
const icons={Home,Grid,Heart,Bag:ShoppingBag,Star,Cart:ShoppingCart,User,Tag};
const palettes={Diwali:['#842146','#FFD36E'],Holi:['#6825A3','#80F5CF'],'Independence Day':['#126644','#FFB35C']};
const imageOK=url=>!url||/^https:\/\/[a-zA-Z0-9.-]+(\/\S*)?$/.test(url);
const input='block w-full min-w-0 mt-1 border rounded-lg p-2 text-sm bg-white';
export function designProblem(d){
  if(d.launcherLogo && !imageOK(d.launcherLogo))return 'Installed app icon · Use an HTTPS image URL';
  const appearanceProblem=homeAppearanceProblem(d.homeAppearance);
  if(appearanceProblem)return appearanceProblem;
  const androidProblem=androidDisplayProblem(d.androidDisplay);
  if(androidProblem)return androidProblem;
  if(d.brandShelves && ['featured','discover','all'].some(k=>!d.brandShelves[k+'Title']?.trim() || !imageOK(d.brandShelves[k+'Image'])))return 'Brands Page · Check section titles and HTTPS images';
  for(const [prefix,name] of [['fest','Festival'],['banner','Banner']]){
    const start=d[prefix+'Start'],end=d[prefix+'End'];
    if((start||end)&&(!start||!end||end<=start))return name+' · Choose an end time after the start';
  }
  if(d.nav.some(n=>!n.label.trim()))return 'Bottom navigation · Add each label';
  if(!imageOK(d.logo))return 'Splash · Use an HTTPS image URL';
  if(d.slides.some(s=>!s.title.trim()||!imageOK(s.image)||!(/^\/(?!\/)[a-zA-Z0-9_?=&/-]*$/.test(s.link)||(s.link&&imageOK(s.link)))))
    return 'Banner · Check title, HTTPS image and destination';
  return '';
}
export function inWindow(d,key,now){
  const start=d[key+'Start'],end=d[key+'End'];
  return d[key+'On']&&(!start&&!end||(Date.parse(start+':00+05:30')<=now&&now<Date.parse(end+':00+05:30')));
}
function move(list,i,delta){
  const copy=[...list];
  copy.splice(i+delta,0,...copy.splice(i,1));
  return copy;
}
function Media({value,onChange,uploadImage,label,onPreview,launcher=false}){
  const [message,set]=useState(''),[preview,setPreview]=useState('');
  useEffect(()=>()=>{if(preview)URL.revokeObjectURL(preview);},[preview]);
  async function upload(e){
    const file=e.target.files?.[0];
    e.target.value='';
    if(!file)return;
    const types=launcher?['image/png','image/jpeg']:['image/png','image/jpeg','image/webp'];
    if(!types.includes(file.type)||file.size>5*1024*1024){
      set(launcher?'Choose a PNG or JPEG up to 5 MB.':'Choose a PNG, JPEG or WebP up to 5 MB.');return;
    }
    const local=URL.createObjectURL(file);
    setPreview(local);onPreview?.(local);
    set('Uploading…');
    try{
      const {url,error}=await uploadImage(file,'images',false);
      if(error||!url||!imageOK(url))throw Error();
      onChange(url);onPreview?.('');set('Uploaded. Save draft or publish to keep this image.');
    }catch{set('Upload failed. Preview is local only. Retry or paste an HTTPS URL.');}
  }
  const image=preview||((value&&imageOK(value))?value:'');
  return <div className="space-y-2">
    <label className="block text-xs">{label}<input className={input} type="text" placeholder="https://…" value={value} maxLength={1024}
      onChange={e=>{setPreview('');onPreview?.('');set('');onChange(e.target.value);}}/></label>
    {uploadImage&&<input className="w-full text-xs" type="file" aria-label={'Upload '+label} accept={launcher?'image/png,image/jpeg':'image/png,image/jpeg,image/webp'} onChange={upload}/>}
    {image&&<img src={image} alt={label+' preview'} className="h-24 w-24 object-contain rounded-lg border bg-white"/>}
    <small role="status">{message}</small>
  </div>;
}
export function DesignControls({section,d,edit,uploadImage:canUpload,tenant,company,onLogoPreview,displayFocus,defaultShapes,onOpenTool}){
  const uploadImage=canUpload && tenant && company ? file=>canUpload(file,'images',false,`studio/${tenant}/${company}`) : undefined;
  const patch=change=>edit({design:{...d,...change}});
  const toggle=(key,label)=><label className="flex items-center gap-2"><input type="checkbox" checked={d[key]} onChange={e=>patch({[key]:e.target.checked})}/>{label}</label>;
  const select=(key,label,choices)=><label className="block text-xs">{label}<select value={d[key]} className={input}
    onChange={e=>patch({[key]:typeof d[key]==='number'?Number(e.target.value):e.target.value})}>
    {choices.map(x=><option key={x}>{x}</option>)}</select></label>;
  const color=(key,label)=><label className="flex items-center gap-2 text-xs"><input type="color" value={d[key]}
    onChange={e=>patch({[key]:e.target.value})}/>{label} · {d[key]}</label>;
  const schedule=prefix=><div className="space-y-2 rounded-xl bg-slate-50 p-3">
    <strong>Schedule · India time</strong>
    {['Start','End'].map(x=><label key={x} className="block text-xs">{x}<input className={input} type="datetime-local"
      value={d[prefix+x]} onChange={e=>patch({[prefix+x]:e.target.value})}/></label>)}
    <button type="button" className="text-xs underline" onClick={()=>patch({[prefix+'Start']:'',[prefix+'End']:''})}>Clear dates · Always when enabled</button>
  </div>;
  const arrows=(key,i,name)=><div className="flex gap-2">{[-1,1].map(n=><button key={n} type="button"
    className="p-2 rounded-lg bg-slate-100 disabled:opacity-30" aria-label={name+(n<0?' up':' down')}
    disabled={!d[key][i+n]} onClick={()=>patch({[key]:move(d[key],i,n)})}>{n<0?<ArrowUp size={16}/>:<ArrowDown size={16}/>}</button>)}</div>;
  const row=(key,i,change)=>patch({[key]:d[key].map((x,j)=>i===j?{...x,...change}:x)});
  const display=d.androidDisplay||{version:1}, header=display.header||{};
  const headerPatch=change=>patch({androidDisplay:{...display,version:1,header:{...header,...change}}});
  return <div className="space-y-4" onKeyDown={e=>{if(e.key==='Enter'&&e.target.tagName==='INPUT')e.preventDefault();}}>
    <h4 className="font-bold">{section}</h4>
    {section==='App Logo & Branding'&&<div className="space-y-4">
      <section className="space-y-2 rounded-xl border p-3">
        <h5 className="font-semibold">1. Installed app icon</h5>
        <Media launcher value={d.launcherLogo||''} label="Upload home-screen icon for next Android build" uploadImage={uploadImage}
          onChange={launcherLogo=>patch({launcherLogo,launcherIcon:'Default'})}/>
        <p className="text-xs text-slate-600">Upload a square, high-resolution PNG. This image is used when preparing the next APK or AAB. Publishing settings alone cannot replace the installed icon.</p>
        <label className="block text-xs">Android icon preset<select className={input} value={d.launcherIcon||'Default'}
          onChange={e=>patch({launcherIcon:e.target.value})}><option>Default</option><option>Cart</option></select></label>
        <div className="flex gap-3">
          <button type="button" className="rounded-2xl border p-2" onClick={()=>patch({launcherIcon:'Default'})}>
            <img src="/nm-192.png" alt="Default icon" className="h-12 w-12 object-contain"/>Default</button>
          <button type="button" className="rounded-2xl border p-2" onClick={()=>patch({launcherIcon:'Cart'})}>
            <svg viewBox="0 0 108 108" className="h-12 w-12 rounded-xl bg-white" aria-label="Cart icon"><path fill="#0753BA" d="M29 34H38L43 42H79L73 63H43L36 40H29Z M44 70a5 5 0 1 0 10 0a5 5 0 1 0 -10 0 M64 70a5 5 0 1 0 10 0a5 5 0 1 0 -10 0"/><path fill="#FFAA19" d="M45 47H72L70 53H47Z M48 57H68L67 60H49Z"/></svg>Cart</button>
        </div>
        <p className="text-xs text-slate-600">Available on updated Android builds. New icon designs require an app update. The launcher may take a moment to refresh.</p>
      </section>
      <section className="space-y-2 rounded-xl border p-3">
        <h5 className="font-semibold">2. Opening splash</h5>
        {toggle('splash','Enable welcome splash')}
        <Media value={d.logo||''} label="Splash logo or full-screen artwork" onPreview={onLogoPreview} uploadImage={uploadImage} onChange={logo=>patch({logo})}/>
        {color('background','Splash background')}{select('animation','Animation',['Fade','Zoom','None'])}{select('duration','Seconds',[1,2,3,4])}
      </section>
      <section className="space-y-2 rounded-xl border p-3">
        <h5 className="font-semibold">3. App header logo</h5>
        <Media value={header.logo||''} label="Header logo" uploadImage={uploadImage} onChange={logo=>headerPatch({logo})}/>
        {[['logoSize','Logo size',24,96,48],['offsetX','Horizontal position',-24,24,0],['offsetY','Vertical position',-24,24,0]].map(([key,label,min,max,fallback])=>
          <label key={key} className="block text-xs">{label} · {header[key]??fallback}px
            <input className="w-full" type="range" min={min} max={max} value={header[key]??fallback} onChange={e=>headerPatch({[key]:Number(e.target.value)})}/></label>)}
      </section>
      <button type="button" className="rounded-lg border px-3 py-2" onClick={()=>patch({launcherIcon:'Default',launcherLogo:'',splash:false,logo:'',background:'#076B58',animation:'Fade',duration:2,
        androidDisplay:{...display,version:1,header:{...header,logo:'',logoSize:48,offsetX:0,offsetY:0}}})}>Reset branding to default</button>
      <p className="text-xs text-slate-600">Save draft and publish to apply. The first Android system splash is bundled with the app.</p>
    </div>}
    {section===designSections[0]&&<>
      {toggle('festOn','Enable festival theme')}
      <div className="flex flex-wrap gap-2">{[...Object.keys(palettes),'Custom'].map(name=>
        <button type="button" key={name} aria-pressed={name===d.festival} className="border px-3 py-2 rounded-xl aria-pressed:bg-slate-900 aria-pressed:text-white"
          onClick={()=>patch({festival:name,primary:palettes[name]?.[0]||d.primary,accent:palettes[name]?.[1]||d.accent})}>{name}</button>)}</div>
      {color('primary','Festival brand')}{color('accent','Festival accent')}{schedule('fest')}
    </>}
    {section===designSections[1]&&d.nav.map((n,i)=><div className="rounded-xl border p-3 space-y-2" key={n.route}>
      <div className="flex flex-wrap items-center justify-between gap-1"><strong>{n.route}</strong>{arrows('nav',i,n.route)}</div>
      <input className={input} maxLength={16} aria-label={n.route+' label'} value={n.label} onChange={e=>row('nav',i,{label:e.target.value})}/>
      <select className={input} aria-label={n.route+' icon'} value={n.icon} onChange={e=>row('nav',i,{icon:e.target.value})}>
        {Object.keys(icons).map(x=><option key={x}>{x}</option>)}</select>
      {n.route!=='Home'&&<label className="flex gap-2"><input type="checkbox" checked={n.visible} onChange={e=>row('nav',i,{visible:e.target.checked})}/>Show {n.route}</label>}
    </div>)}
    {section===designSections[2]&&<>
      {toggle('splash','Enable splash screen')}
      <Media value={d.logo} label="Splash image URL" onPreview={onLogoPreview} uploadImage={uploadImage} onChange={logo=>patch({logo})}/>
      <p className="text-xs text-slate-500">The image fills the app screen. Use a portrait image for the best fit.</p>
      {color('background','Background')}{select('animation','Animation',['Fade','Zoom','None'])}{select('duration','Seconds',[1,2,3,4])}
    </>}
    {section===designSections[3]&&<>
      {toggle('bannerOn','Enable Studio slider')}
      <p className="text-xs text-slate-600">Banner cards follow each image’s original proportions automatically.</p>{select('speed','Seconds per slide',[3,5,8,10])}
      {d.slides.map((s,i)=><div className="border rounded-xl p-3 space-y-2" key={i}>
        <div className="flex flex-wrap gap-2 justify-between items-center">Slide {i+1}{arrows('slides',i,'Slide '+(i+1))}</div>
        <input className={input} aria-label={'Slide title '+(i+1)} maxLength={60} value={s.title} onChange={e=>row('slides',i,{title:e.target.value})}/>
        <Media value={s.image} label={'Slide image '+(i+1)} uploadImage={uploadImage} onChange={image=>row('slides',i,{image})}/>
        <label className="block text-xs">Destination · /route or HTTPS<input className={input} maxLength={300} value={s.link} onChange={e=>row('slides',i,{link:e.target.value})}/></label>
        {d.slides.length>1&&<button type="button" className="text-red-700" onClick={()=>patch({slides:d.slides.filter((_,j)=>i!==j)})}>Remove slide</button>}
      </div>)}
      {d.slides.length<5&&<button type="button" className="underline" onClick={()=>patch({slides:[...d.slides,{...defaults.slides[0],title:'New offer'}]})}>Add slide</button>}
      {schedule('banner')}
    </>}
    {section==='Home appearance'&&<HomeAppearanceControls value={d.homeAppearance}
      change={homeAppearance=>patch({homeAppearance})} Media={Media} uploadImage={uploadImage} tenant={tenant} company={company}/>}
    {section==='Android display'&&<AndroidDisplayDesign initialFocus={displayFocus} defaultShapes={defaultShapes} onOpenTool={onOpenTool} tenant={tenant} company={company} value={d.androidDisplay} patch={androidDisplay=>patch({androidDisplay})} Media={Media} uploadImage={uploadImage}/>}
    {section==='Brands Page'&&<BrandShelvesManager tenant={tenant} company={company} value={d.brandShelves}
      edit={change=>patch({brandShelves:{...brandShelvesDefaults,...d.brandShelves,...change}})} Media={Media} uploadImage={uploadImage}/>}
    {section===designSections[4]&&<>
      {select('size','Maximum image size · px',[36,48,60,72])}{select('columns','Items per row',[2,3,4,5,6])}
      {select('gap','Spacing · px',[0,4,8,12])}{select('border','Border · px',[0,1,2,3])}{color('outline','Border color')}{toggle('shadow','Image shadow')}
      <WebsiteCardDesign d={d} patch={patch}/>
    </>}
  </div>;
}

export function NavPreview({d,brand}){
  return <div className="flex p-2" style={brand}>{d.nav.filter(n=>n.visible).map(n=>{
    const Icon=icons[n.icon];
    return <div key={n.route} className="flex-1 min-w-0 text-center" style={{fontSize:10}}><Icon className="mx-auto" size={18}/>{n.label}</div>;
  })}</div>;
}
export function BannerPreview({d,accent}){
  const [index,set]=useState(0);
  const [pause,stop]=useState(false);
  const count=d.slides.length;
  useEffect(()=>{
    if(count<2||pause||window.matchMedia('(prefers-reduced-motion: reduce)').matches)return;
    const timer=setInterval(()=>set(i=>(i+1)%count),d.speed*1000);
    return ()=>clearInterval(timer);
  },[count,d.speed,pause]);
  const slide=d.slides[index%count];
  return <>
    <div style={{...accent,aspectRatio:d.ratio.replace(':',' / ')}} className="relative rounded-xl overflow-hidden flex items-center justify-center">
      {slide.image&&imageOK(slide.image)&&<img alt="" referrerPolicy="no-referrer" className="absolute inset-0 w-full h-full object-cover" src={slide.image}/>}
      <strong className="relative px-2 py-1 rounded-lg text-xs max-h-full overflow-auto" style={accent}>{slide.title}</strong>
    </div>
    <small className="block">{slide.link}</small>
    {count>1&&<div className="flex justify-center gap-2 text-xs">
      {d.slides.map((_,i)=><button type="button" key={i} className="underline" aria-pressed={i===index%count} onClick={()=>set(i)}>{i+1}</button>)}
      <button type="button" onClick={()=>stop(!pause)}>{pause?'Play':'Pause'}</button></div>}
  </>;
}
export function SplashPreview({d,title,ink,previewLogo}){
  const [run,replay]=useState(0);
  const image=previewLogo||(d.logo&&imageOK(d.logo)?d.logo:'');
  return <div className="text-center">
    <div className="relative overflow-hidden grid place-items-center" style={{height:350,background:d.background,color:ink(d.background)}}>
      <div key={run+d.animation+d.duration} className="absolute inset-0 grid place-items-center"
        style={{animation:!window.matchMedia('(prefers-reduced-motion: reduce)').matches&&d.animation!=='None'?'studio'+d.animation+' '+d.duration+'s ease-out':'none'}}>
        {image?<img referrerPolicy="no-referrer" className="w-full h-full object-cover" src={image} alt="Full-screen splash preview"/>:<strong>{title}</strong>}
      </div>
    </div>
    <button type="button" onClick={()=>replay(run+1)} className="underline text-xs mt-3">Replay · {d.duration}s</button>
  </div>;
}

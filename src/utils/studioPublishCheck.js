import {contactHref,indiaInstant,isSafeLink} from './studioEngagement.js';

const text=v=>typeof v==='string'?v.trim():'';
const items=v=>Array.isArray(v)?v:[];
import {studioImageUrl} from './studioImageUrl.js';
import {collectStudioPhotos} from './studioPhotoCheck.js';
export {studioImageUrl};
const bannerLink=v=>typeof v==='string'&&(/^\/(?!\/)[A-Za-z0-9_?=&/-]*$/.test(v)||Boolean(studioImageUrl(v)));

export function getStudioPublishIssues(config){
  if(!config)return [];
  const issues=[];
  const toolFor={'Announcement':'Announcement','Popup':'Popup','Festival theme':'Festival theme',
    'Banner manager':'Banner manager','Splash screen':'Splash screen','Flash Sale':'Flash Sale',
    'Marketing':'Marketing','Floating Button':'Floating Button','Custom Page Builder':'Custom Page Builder','Artwork':'Android display'};
  const add=(severity,section,message)=>issues.push({severity,section,message,tool:toolFor[section]});
  const checkWindow=(section,start,end,required=false)=>{
    if(!required&&!start&&!end)return;
    if(!(indiaInstant(start)<indiaInstant(end)))add('error',section,'Choose a valid India-time start and a later end.');
  };
  const h=config.home||{},d=config.design||{},e=config.engagement||{},t=config.tools||{};
  if(config.enabled&&!text(config.notice))add('warning','Announcement','The enabled notice has no text.');
  if(h.popup&&(!text(h.headline)||!text(h.message)))add('warning','Popup','Add both the title and the message.');
  if(d.festOn)checkWindow('Festival theme',d.festStart,d.festEnd);
  if(d.bannerOn){
    checkWindow('Banner manager',d.bannerStart,d.bannerEnd);
    if(!items(d.slides).length)add('warning','Banner manager','No banner slides are configured.');
    items(d.slides).forEach((slide,i)=>{
      if(!text(slide?.image))add('warning','Banner manager','Slide '+(i+1)+' has no photo; Studio will show a text fallback.');
      else if(!studioImageUrl(slide.image))add('error','Banner manager','Slide '+(i+1)+' has an invalid HTTPS image address.');
      if(!text(slide?.link))add('warning','Banner manager','Slide '+(i+1)+' has no destination.');
      else if(!bannerLink(slide.link))add('error','Banner manager','Slide '+(i+1)+' has an invalid destination.');
    });
  }
  if(d.splash&&d.logo&&!studioImageUrl(d.logo))add('error','Splash screen','The logo must have a valid HTTPS image address.');
  if(d.splash&&!text(d.logo))add('warning','Splash screen','No logo is set; Studio will show the default icon.');
  if(e.flash?.enabled){
    checkWindow('Flash Sale',e.flash.start,e.flash.end,true);
    if(!/^[1-9]\d{0,17}$/.test(e.flash.offerId||''))add('warning','Flash Sale','Choose the existing eligible product for this countdown.');
  }
  if(t.campaign&&!text(t.banner))add('warning','Marketing','The enabled offer campaign has no heading.');
  if(e.floating?.enabled&&!contactHref(e.floating))add('error','Floating Button','Check the enabled support link or international phone number.');
  for(const page of items(e.pages).filter(p=>p?.enabled)){
    const label=text(page.title)||text(page.slug)||'Untitled page';
    for(const [i,b] of items(page.blocks).entries()){
      const name=label+': section '+(i+1);
      if(['Image','Banner'].includes(b?.type)){
        if(!text(b.target))add('warning','Custom Page Builder',name+' is missing its photo.');
        else if(!studioImageUrl(b.target))add('error','Custom Page Builder',name+' has an invalid HTTPS image address.');
      }
      if(b?.type==='Button'&&!isSafeLink(b.target))add('error','Custom Page Builder',name+' has an invalid button destination.');
    }
  }
  for(const photo of collectStudioPhotos(config)){
    if(!photo.valid)add('error','Artwork',photo.label+' has an invalid HTTPS image address.');
  }
  const appearance=d.homeAppearance||{}, android=d.androidDisplay||{};
  for(const [key,s] of Object.entries(appearance.sections||{})){
    const a=android.sections?.[key];
    if(!a)continue;
    if((text(s?.color)&&text(a.color))||(text(s?.image)&&text(a.background))){
      issues.push({severity:'warning',section:'Home appearance',tool:'Home appearance',
        message:key+' has both Home appearance and Android display styling. Home appearance takes priority for the matching field.'});
    }
  }
  return issues;
}

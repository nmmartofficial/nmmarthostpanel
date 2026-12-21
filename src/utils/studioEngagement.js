export const textKeys = {homeTitle:'Home · Heading',search:'Home · Search placeholder',add:'Product · Add button',checkout:'Cart · Checkout button',emptyCart:'Cart · Empty message'};
export const corners=['top-left','top-right','bottom-left','bottom-right'];
export const blockTypes=['Text','Image','Banner','Products','Button'];
const slugPattern=/^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const idsPattern=/^[1-9]\d{0,17}(?:,[1-9]\d{0,17}){0,11}$/;
const localPattern=/^\/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/;
const httpsPattern=/^https:\/\/[A-Za-z0-9.-]+(?::[0-9]+)?(?:[/?#][^\s\\]*)?$/i;
export const pagePath=slug=>'/pages/'+slug;
export const isSafeLink=value=>localPattern.test(value)||httpsPattern.test(value);
const text=(v,n)=>typeof v==='string'&&v.length<=n;
export function indiaInstant(value){
  if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value))return NaN;
  const instant=Date.parse(value+':00+05:30');
  if(!Number.isFinite(instant)||new Date(instant+19800000).toISOString().slice(0,16)!==value)return NaN;
  return instant;
}
export function flashClock(f,now){
  const start=indiaInstant(f.start),end=indiaInstant(f.end);
  if(!f.enabled||!Number.isFinite(start)||!(end>start)||now>=end)return null;
  return {scheduled:now<start, seconds:Math.ceil(((now<start?start:end)-now)/1000)};
}
export function contactHref(f){
  if(!f.enabled)return null;
  if(f.action==='Customer Support')return isSafeLink(f.target)?f.target:null;
  if(!/^\+[1-9]\d{7,14}$/.test(f.target))return null;
  return f.action==='WhatsApp'?'https://wa.me/'+f.target.slice(1):f.action==='Call'?'tel:'+f.target:null;
}
export function engagementProblem(e){
  if(!e?.flash||!e.floating||!e.text||!Array.isArray(e.pages))return 'Invalid Studio configuration';
  const {flash:f,floating:c}=e;
  if(!text(f.title,72)||((f.start||f.end)&&!(indiaInstant(f.start)<indiaInstant(f.end)))||(f.offerId&&!/^[1-9]\d{0,17}$/.test(f.offerId))||
     (f.enabled&&(!f.title.trim()||!f.offerId||!f.start||!f.end)))return 'Flash Sale · Enter an existing offer ID and valid India-time window';
  if(!text(c.target,250)||!text(c.label,36)||!/^#[0-9A-Fa-f]{6}$/.test(c.color)||!corners.includes(c.corner)||
    !['WhatsApp','Call','Customer Support'].includes(c.action)||!['All','Home','Catalog','Custom pages'].includes(c.page)||![40,48,56].includes(c.size)||
    (c.enabled&&(!c.label.trim()||!contactHref(c))))return 'Floating Button · Check the label and destination';
  if(['en','hi'].some(locale=>!e.text[locale]||Object.keys(textKeys).some(key=>!text(e.text[locale][key],90))))return 'App Text Manager · Check text length';
  const used=new Set();
  if(e.pages.length>5)return 'Custom Page Builder · Use up to five pages';
  for(const p of e.pages){
    if(!text(p.title,90)||!text(p.slug,60)||!Array.isArray(p.blocks)||p.blocks.length>6||
       (p.slug&&(!slugPattern.test(p.slug)||used.has(p.slug)))||(p.enabled&&(!p.slug||!p.title.trim()||!p.blocks.length)))return 'Custom Page Builder · Use a unique URL, title and at least one section';
    if(p.slug)used.add(p.slug);
    for(const b of p.blocks){
      if(!blockTypes.includes(b.type)||!text(b.title,90)||!text(b.body,600)||!text(b.target,250)||
         (b.target&&(['Image','Banner'].includes(b.type)?!httpsPattern.test(b.target):b.type==='Products'?!idsPattern.test(b.target):b.type==='Button'?!isSafeLink(b.target):true))||
         (p.enabled&&((b.type==='Text'&&!b.title.trim()&&!b.body.trim())||(b.type!=='Text'&&!b.target)||(b.type==='Button'&&!b.title.trim()))))return 'Custom Page Builder · Check section content and links';
    }
  }
  return '';
}

import {studioImageUrl} from './studioImageUrl.js';

// Include configured Studio artwork only. Catalog product photos are checked in the catalog.
export function collectStudioPhotos(config){
  const found=new Map();
  const add=(value,label)=>{
    if(typeof value!=='string'||!value.trim())return;
    const url=studioImageUrl(value);
    const key=url||value;
    if(!found.has(key))found.set(key,{url,label,valid:Boolean(url)});
  };
  const d=config?.design||{}, a=d.androidDisplay||{}, h=d.homeAppearance||{};
  if(d.splash)add(d.logo,'Splash screen');
  if(d.bannerOn)(Array.isArray(d.slides)?d.slides:[]).forEach((s,i)=>add(s?.image,'Banner '+(i+1)));
  for(const key of ['background','logo'])add(a.header?.[key],'Android header · '+key);
  add(a.navigation?.background,'Android navigation background');
  for(const [key,url] of Object.entries(a.navigation?.images||{}))add(url,'Navigation · '+key);
  for(const [key,s] of Object.entries(a.sections||{}))add(s?.background,'Android section · '+key);
  for(const [key,c] of Object.entries(a.cards||{})){
    add(c?.image,'Android card · '+key);
    for(const [id,item] of Object.entries(c?.items||{}))add(item?.image,'Android '+key+' · '+id);
  }
  add(h.base?.image,'Home shared style');
  for(const [key,s] of Object.entries(h.sections||{}))add(s?.image,'Home appearance · '+key);
  for(const [key,entries] of Object.entries(h.items||{}))
    for(const [id,s] of Object.entries(entries||{}))add(s?.image,'Home '+key+' · '+id);
  return [...found.values()];
}

export function loadStudioPhoto(url,timeout=6000){
  return new Promise(resolve=>{
    const image=new Image();
    let done=false;
    const finish=ok=>{
      if(done)return;
      done=true;clearTimeout(timer);
      image.onload=null;image.onerror=null;
      if(!ok)image.removeAttribute('src');
      resolve(ok);
    };
    const timer=setTimeout(()=>finish(false),timeout);
    image.onload=()=>finish(true);
    image.onerror=()=>finish(false);
    image.src=url;
  });
}

// Limit concurrent requests and total browser loads.
export async function checkStudioPhotos(photos,load=loadStudioPhoto){
  const selected=photos.slice(0,80), results=new Array(selected.length);
  let index=0;
  async function worker(){
    while(index<selected.length){
      const i=index++, photo=selected[i];
      let ok=false;
      try{ok=photo.valid&&await load(photo.url);}catch{ok=false;}
      results[i]={...photo,ok:Boolean(ok)};
    }
  }
  await Promise.all(Array.from({length:Math.min(4,selected.length)},worker));
  return results;
}

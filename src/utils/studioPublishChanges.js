
const grouped={
  theme:{label:'Theme',tool:'Theme'},
  home:{label:'Header and product cards',tool:'Header'},
  notice:{label:'Announcement',tool:'Announcement'},
  popup:{label:'Home popup',tool:'Popup'},
  banner:{label:'App banner',tool:'Banner manager',channel:'Android'},
  websiteCards:{label:'Website card design',tool:'Advanced images',channel:'Website'},
  android:{label:'Android display',tool:'Android display',channel:'Android'},
  design:{label:'Other design settings',tool:'Advanced images'},
  shopping:{label:'Shopping experience',tool:'Product details'},
  engagement:{label:'Customer experience',tool:'Flash Sale'},
  services:{label:'Marketing, checkout and features',tool:'Checkout'},
  hours:{label:'Store hours and holidays',tool:'Store Hours & Holiday Manager'},
  other:{label:'Other Studio settings'}
};
const metadata=new Set(['version','revision','enabled_at','updated_at','festival_active','banner_active']);
const theme=new Set(['brand','accent','font','scale','mode']);
const banners=new Set(['bannerOn','bannerStart','bannerEnd','slides','speed','bannerAutoplay','bannerDots','bannerRatio']);
const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
function normalized(value){
  if(Array.isArray(value))return value.map(normalized);
  if(object(value))return Object.fromEntries(Object.keys(value).sort().map(key=>[key,normalized(value[key])]));
  return value;
}
const equal=(left,right)=>JSON.stringify(normalized(left))===JSON.stringify(normalized(right));
function keys(left,right){
  return [...new Set([...Object.keys(object(left)?left:{}),...Object.keys(object(right)?right:{})])];
}
function group(root,child){
  if(theme.has(root))return 'theme';
  if(root==='enabled'||root==='notice')return 'notice';
  if(root==='home')return ['popup','headline','message'].includes(child)?'popup':'home';
  if(root==='design'){
    if(child==='websiteCards')return 'websiteCards';
    if(child==='androidDisplay')return 'android';
    return banners.has(child)?'banner':'design';
  }
  if(root==='shopping')return 'shopping';
  if(root==='engagement')return 'engagement';
  if(root==='tools')return 'services';
  if(root==='store_hours')return 'hours';
  return 'other';
}
export function listStudioChanges(live,draft){
  if(!object(live)||!object(draft))return [];
  const counts=new Map();
  for(const root of keys(live,draft)){
    if(metadata.has(root)||equal(live[root],draft[root]))continue;
    const left=live[root], right=draft[root];
    const children=object(left)||object(right)?keys(left,right):[];
    const mark=child=>{
      const id=group(root,child);
      counts.set(id,(counts.get(id)||0)+1);
    };
    if(!children.length)mark(undefined);
    else for(const child of children)if(!equal(left?.[child],right?.[child]))mark(child);
  }
  return Object.entries(grouped).filter(([id])=>counts.has(id)).map(([id,info])=>({id,...info,fields:counts.get(id)}));
}

/** Produce the selected live snapshot; the current full draft is kept as the remainder. */
export function selectedStudioConfig(live,draft,ids){
  const selected=new Set(ids);
  const groups=listStudioChanges(live,draft);
  if(!groups.length||!selected.size||selected.size>=groups.length||
     [...selected].some(id=>!groups.some(x=>x.id===id)||id==='other'))return null;
  const result=structuredClone(live);
  for(const root of keys(live,draft)){
    if(metadata.has(root)||equal(live[root],draft[root]))continue;
    const left=live[root], right=draft[root];
    if(object(left)||object(right)){
      const next=object(left)?structuredClone(left):{};
      let changed=false;
      for(const child of keys(left,right)){
        if(equal(left?.[child],right?.[child])||!selected.has(group(root,child)))continue;
        changed=true;
        if(right&&Object.hasOwn(right,child))Object.defineProperty(next,child,{value:structuredClone(right[child]),enumerable:true,writable:true,configurable:true});
        else delete next[child];
      }
      if(changed)Object.defineProperty(result,root,{value:next,enumerable:true,writable:true,configurable:true});
    }else if(selected.has(group(root))){
      if(Object.hasOwn(draft,root))Object.defineProperty(result,root,{value:structuredClone(right),enumerable:true,writable:true,configurable:true});
      else delete result[root];
    }
  }
  return result;
}

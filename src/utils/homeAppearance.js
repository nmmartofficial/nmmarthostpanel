export const homeAreas={
  header:'Header',home:'Entire Home background',hero:'Hero banner',promo:'Offer banner',
  categories:'Shop by Category',brands:'Shop by Brand',subcategories:'Subcategories',
  deals:'Top Deals',bestsellers:'Best Sellers',new:'New Arrivals',budget:'Budget Store',
  recommended:'Recommended',recent:'Recently Viewed',all:'All Products',
  combo:'Combo Offers',footer:'Footer',announcement:'Announcement'
};
export const itemAreas=['categories','brands','subcategories'];
const colors=['color','text','buttonColor','buttonText'];
const choices={fit:['cover','contain'],position:['center','top','bottom','left','right'],buttonShape:['pill','rounded','square']};
const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
function styleOK(s){
  if(!object(s))return false;
  return Object.entries(s).every(([k,v])=>{
    if(colors.includes(k))return typeof v==='string'&&(v===''||/^#[0-9a-f]{6}$/i.test(v));
    if(k==='image')return typeof v==='string'&&v.length<=1024&&(v===''||/^https:\/\/[a-zA-Z0-9.-]+(\/[^\s\\]*)?$/.test(v));
    if(Object.hasOwn(choices,k))return choices[k].includes(v);
    if(k==='shade')return Number.isInteger(v)&&v>=0&&v<=80;
    return k==='showLabel'&&typeof v==='boolean';
  });
}
export function homeAppearanceProblem(a){
  if(a===undefined)return '';
  if(!object(a)||a.version!==1||Object.keys(a).some(k=>!['version','base','sections','items'].includes(k))||
    new TextEncoder().encode(JSON.stringify(a)).length>20000||
    (a.base!==undefined&&!styleOK(a.base)))return 'Home appearance · Check the design settings.';
  if(a.sections!==undefined&&(!object(a.sections)||Object.entries(a.sections).some(([k,v])=>!Object.hasOwn(homeAreas,k)||!styleOK(v))))
    return 'Home appearance · Invalid section settings.';
  if(a.items!==undefined&&(!object(a.items)||Object.entries(a.items).some(([k,v])=>
    !itemAreas.includes(k)||!object(v)||Object.keys(v).length>40||
    Object.entries(v).some(([id,s])=>!(/^[1-9][0-9]{0,14}$/.test(id))||!styleOK(s)))))
    return 'Home appearance · Check card IDs and settings.';
  return '';
}
// Values cascade from the shared style to the section, then the specific catalog card.
export function resolveHomeAppearance(a,section,id){
  return {...a?.base,...a?.sections?.[section],...(id?a?.items?.[section]?.[String(id)]:{})};
}

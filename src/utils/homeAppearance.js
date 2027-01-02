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
    if(k==='title')return typeof v==='string'&&v.length<=60;
    if(k==='spacing')return ['Compact','Regular','Spacious'].includes(v);
    if(Object.hasOwn(choices,k))return choices[k].includes(v);
    if(k==='shade')return Number.isInteger(v)&&v>=0&&v<=80;
    return k==='showLabel'&&typeof v==='boolean';
  });
}
export function homeAppearanceProblem(a){
  if(a===undefined)return '';
  if(!object(a)||a.version!==1||Object.keys(a).some(k=>!['version','base','sections','items','categoryRows','brandRows'].includes(k))||
    new TextEncoder().encode(JSON.stringify(a)).length>20000||
    (a.base!==undefined&&!styleOK(a.base)))return 'Home appearance · Check the design settings.';
  for(const key of ['categoryRows','brandRows'])
    if(a[key]!==undefined&&(!Array.isArray(a[key])||a[key].length>13||
      a[key].some(c=>c!==null&&(typeof c!=='string'||!/^#[0-9a-f]{6}$/i.test(c)))))
      return 'Home appearance · Check row colors.';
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

// Applying a palette changes colors only. Images, visibility and card overrides stay intact.
export const homePalettes={
  fresh:{name:'Fresh market',base:{color:'#f1f8f3',text:'#173b31',buttonColor:'#087a54',buttonText:'#ffffff',buttonShape:'rounded'},
    sections:{header:{color:'#d9efe4',text:'#173b31'},categories:{color:'#e3f3e8'},brands:{color:'#e5f1ff'},deals:{color:'#fff1dc'},combo:{color:'#e1f3e9'}}},
  blue:{name:'Classic blue',base:{color:'#f1f5fc',text:'#172b49',buttonColor:'#0759cb',buttonText:'#ffffff',buttonShape:'rounded'},
    sections:{header:{color:'#dceaff',text:'#172b49'},categories:{color:'#e2efff'},brands:{color:'#e9e6ff'},deals:{color:'#fff0da'},combo:{color:'#e1f2ff'}}},
  warm:{name:'Warm bazaar',base:{color:'#fff8ef',text:'#442b20',buttonColor:'#b84d16',buttonText:'#ffffff',buttonShape:'rounded'},
    sections:{header:{color:'#ffe6c7',text:'#442b20'},categories:{color:'#fff0dd'},brands:{color:'#f5e8dd'},deals:{color:'#ffe7d5'},combo:{color:'#e9f2df'}}},
  mint:{name:'Mint freshness',base:{color:'#effaf6',text:'#17483d',buttonColor:'#087964',buttonText:'#ffffff',buttonShape:'rounded'},
    sections:{header:{color:'#ccefe4',text:'#17483d'},categories:{color:'#d9f4e9'},brands:{color:'#e2f4f2'},deals:{color:'#fff1d8'},combo:{color:'#d9f1df'}}},
  lavender:{name:'Lavender',base:{color:'#f7f3ff',text:'#342354',buttonColor:'#6941b5',buttonText:'#ffffff',buttonShape:'rounded'},
    sections:{header:{color:'#e7dcff',text:'#342354'},categories:{color:'#eee5ff'},brands:{color:'#e4ebff'},deals:{color:'#fce6ef'},combo:{color:'#e5dcfa'}}},
  ocean:{name:'Ocean teal',base:{color:'#eff9fc',text:'#12374b',buttonColor:'#087f99',buttonText:'#ffffff',buttonShape:'rounded'},
    sections:{header:{color:'#d1edf5',text:'#12374b'},categories:{color:'#dff4fa'},brands:{color:'#dcecf7'},deals:{color:'#fff0d4'},combo:{color:'#d7f2ee'}}},
  rose:{name:'Rose pink',base:{color:'#fff4f6',text:'#512636',buttonColor:'#b33360',buttonText:'#ffffff',buttonShape:'rounded'},
    sections:{header:{color:'#f9dce6',text:'#512636'},categories:{color:'#fce5ed'},brands:{color:'#f3e2f2'},deals:{color:'#ffe5d2'},combo:{color:'#f7d9df'}}},
  citrus:{name:'Citrus sunshine',base:{color:'#fffbea',text:'#43351b',buttonColor:'#916000',buttonText:'#ffffff',buttonShape:'rounded'},
    sections:{header:{color:'#ffe9a8',text:'#43351b'},categories:{color:'#fff1bd'},brands:{color:'#e9f2c9'},deals:{color:'#ffdfbc'},combo:{color:'#e6f0bd'}}},
  slate:{name:'Slate premium',base:{color:'#f0f3f7',text:'#233146',buttonColor:'#344e70',buttonText:'#ffffff',buttonShape:'rounded'},
    sections:{header:{color:'#d9e2ee',text:'#233146'},categories:{color:'#e2e9f2'},brands:{color:'#e5e2f0'},deals:{color:'#f5e8d7'},combo:{color:'#dbe7eb'}}},
  festive:{name:'Festive marigold',base:{color:'#fff7ed',text:'#492812',buttonColor:'#a94712',buttonText:'#ffffff',buttonShape:'rounded'},
    sections:{header:{color:'#ffdeb0',text:'#492812'},categories:{color:'#ffebc6'},brands:{color:'#fce0db'},deals:{color:'#ffd6b0'},combo:{color:'#f1e2bd'}}},
  forest:{name:'Forest & cream',base:{color:'#f5f7ec',text:'#273b25',buttonColor:'#386332',buttonText:'#ffffff',buttonShape:'rounded'},
    sections:{header:{color:'#dbe8ce',text:'#273b25'},categories:{color:'#e4efd8'},brands:{color:'#e9e5cf'},deals:{color:'#f6e5c4'},combo:{color:'#d4e6c9'}}},
  berry:{name:'Berry plum',base:{color:'#faf1f8',text:'#48233e',buttonColor:'#87366d',buttonText:'#ffffff',buttonShape:'rounded'},
    sections:{header:{color:'#ecd6e8',text:'#48233e'},categories:{color:'#f2dfed'},brands:{color:'#e6ddf5'},deals:{color:'#fce5d8'},combo:{color:'#ebd0e3'}}}
};
export function applyHomePalette(appearance,key){
  const palette=homePalettes[key];
  if(!palette)return appearance;
  const current=appearance||{version:1};
  const sections={...current.sections};
  // Remove older section color overrides so the new shared palette is visible.
  const colorKeys=['color','text','buttonColor','buttonText','buttonShape'];
  for(const area of new Set([...Object.keys(sections),...Object.keys(palette.sections)])){
    const next={...sections[area]};
    for(const field of colorKeys)delete next[field];
    sections[area]={...next,...palette.sections[area]};
  }
  return {...current,version:1,base:{...current.base,...palette.base},sections};
}

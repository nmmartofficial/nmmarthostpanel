
import React from 'react';
import { Package, ShoppingBag, Grid, Layers } from 'lucide-react';

const kinds=[['product','Product',Package],['brand','Brand',ShoppingBag],['category','Category',Grid],['subcategory','Subcategory',Layers]];
const defaults={size:'Default',color:'',corner:'Default',imageFit:'Default'};
const choices={size:['Default','Small','Medium','Large'],corner:['Default','Square','Rounded','Soft'],imageFit:['Default','Compact','Full']};
const widths={product:[88,78,88,110],brand:[62,50,70,93],category:[62,50,70,93],subcategory:[60,47,57,79]};
const radii={Default:14,Square:0,Rounded:12,Soft:24};

export function WebsiteCardPreview({cards}){
 return <div className="grid grid-cols-2 gap-2" aria-label="Website card preview">
  {kinds.map(([key,label,Icon])=>{
   const v={...defaults,...cards?.[key]};
   const width=widths[key][Math.max(0,choices.size.indexOf(v.size))];
   return <div key={key} className="rounded-xl border bg-white p-2 text-center">
    <div style={{width,maxWidth:'100%',height:key==='product'?Math.round(width*1.2):width,background:v.color||'#FFFFFF',borderRadius:radii[v.corner]}}
     className="mx-auto flex items-center justify-center border border-slate-200 text-blue-700">
      <Icon size={v.imageFit==='Full'?34:v.imageFit==='Compact'?20:26} aria-hidden="true"/>
    </div><p className="mt-1 text-xs font-semibold">{label}</p>
   </div>;
  })}
 </div>;
}
export default function WebsiteCardDesign({d,patch}){
 const cards=d.websiteCards||{};
 const edit=(key,change)=>patch({websiteCards:{...cards,[key]:{...defaults,...cards[key],...change}}});
 const reset=(key)=>{const next={...cards};delete next[key];if(key==='product'&&cards.product?.pngMode===true)next.product={...defaults,pngMode:true};patch({websiteCards:next});};
 return <section className="space-y-3 border-t pt-4">
  <h5 className="font-bold">Website card controls</h5>
  <p className="text-xs text-slate-600">Change each card separately. Save draft to keep your settings, then Publish to apply them to the website. Android is not affected.</p>
  <label className="flex min-h-12 items-start gap-3 rounded-xl border border-blue-200 bg-blue-50 p-3">
    <input className="mt-1 h-5 w-5 shrink-0 accent-blue-700" type="checkbox" role="switch" aria-describedby="website-png-help"
      checked={cards.product?.pngMode===true} onChange={event=>edit('product',{pngMode:event.target.checked})}/>
    <span><strong className="block text-blue-950">PNG Mode · all website product cards</strong>
      <span className="block text-xs text-slate-700" id="website-png-help">Publish to turn it on or off across the website. Clean white photo backgrounds can become transparent; other photos stay as they are. Original photos are not replaced. Android is not changed.</span>
    </span>
  </label>
  {kinds.map(([key,label])=>{
   const current={...defaults,...cards[key]};
   return <fieldset key={key} className="rounded-xl border p-3">
    <legend className="px-1 font-semibold">{label} card</legend>
    <div className="grid grid-cols-2 gap-2">
     {[['size','Size'],['corner','Corners'],['imageFit','Image space']].map(([field,title])=><label className="min-w-0 text-xs" key={field}>
       {title}<select value={current[field]} aria-label={label+' '+title.toLowerCase()} className="mt-1 block w-full rounded-lg border bg-white p-2"
        onChange={e=>edit(key,{[field]:e.target.value})}>{choices[field].map(v=><option key={v}>{v}</option>)}</select>
      </label>)}
     <label className="text-xs">{'Background color'}<input type="color" aria-label={label+' background color'} className="mt-1 block h-9 w-full rounded border"
      value={current.color||'#ffffff'} onChange={e=>edit(key,{color:e.target.value})}/></label>
    </div>
    <div className="mt-2 flex flex-wrap gap-4 text-xs">
      <button type="button" onClick={()=>edit(key,{color:'#ffffff'})} className="min-h-8 underline">Use white</button>
      <button type="button" disabled={!cards[key]} onClick={()=>reset(key)} className="min-h-8 underline disabled:opacity-50">Reset {label.toLowerCase()} card</button>
    </div>
   </fieldset>;
  })}
  <WebsiteCardPreview cards={cards}/>
 </section>;
}

import React,{useState} from 'react';
import {Apple,Milk,Leaf,Search} from 'lucide-react';

export const shoppingSections=['Product details','Cart customization','Search management','Product badges','Out of stock'];
const badges={best:'Bestseller',fresh:'New',trend:'Trending',limited:'Limited stock'};
const samples=[['Apples',Apple],['Milk',Milk],['Mint',Leaf]];
const input='block bg-white text-slate-900 p-2 rounded-lg border w-full mt-1';
const terms=s=>s.terms.split(',').map(x=>x.trim()).filter(Boolean);
export function shoppingProblem(s){
  if((s.buy&&!s.buyLabel.trim())||(s.add&&!s.addLabel.trim()))return 'Product details · Enter button labels';
  if(!s.threshold||(s.savings&&!s.savingText.trim()))return 'Cart · Check threshold and savings text';
  if(s.trending&&!terms(s).length)return 'Search · Add a trending term';
  if(!s.limit)return 'Badges · Enter a positive stock threshold';
  if(!s.unavailable.trim()||(s.notify&&!s.notifyLabel.trim()))return 'Out of stock · Enter labels';
  return '';
}

export function ShoppingControls({section,v,edit}){
  const s=v.shopping;
  const patch=(key,value)=>edit({shopping:{...s,[key]:value}});
  const toggle=(key,label)=><label className="flex items-center gap-2"><input type="checkbox" checked={s[key]}
    onChange={e=>patch(key,e.target.checked)}/>{label}</label>;
  const text=(key,label,maxLength=32)=><label className="block text-xs">{label}<input className={input}
    value={s[key]} maxLength={maxLength} onChange={e=>patch(key,e.target.value)}/></label>;
  const number=(key,label,maxLength)=><label className="block text-xs">{label}<input inputMode="numeric" className={input}
    value={s[key]||''} maxLength={maxLength} onChange={e=>{if(/^\d*$/.test(e.target.value))patch(key,Number(e.target.value));}}/></label>;
  const select=(key,label,options)=><label className="block text-xs">{label}<select className={input} value={s[key]}
    onChange={e=>patch(key,e.target.value)}>{options.map(item=><option key={item}>{item}</option>)}</select></label>;
  const header=change=>edit({home:{...v.home,...change}});
  return <div className="space-y-4" onKeyDown={e=>{if(e.key==='Enter'&&e.target.tagName==='INPUT')e.preventDefault();}}>
    <h4 className="font-bold">{section}</h4>
    {section===shoppingSections[0]&&<>
      {toggle('slider','Image slider')}{select('gallery','Gallery ratio',['Square','Wide'])}
      {toggle('description','Product description')}{toggle('rating','Star rating')}
      {toggle('buy','Buy now button')}{text('buyLabel','Buy now label')}
      {toggle('add','Add to cart button')}{text('addLabel','Add to cart label')}
    </>}
    {section===shoppingSections[1]&&<>
      {toggle('savings','Show savings')}{text('savingText','Savings message · use {amount}',90)}
      {toggle('progress','Free delivery progress')}{number('threshold','Display threshold ₹',7)}
      <p className="text-xs text-slate-500">Match this to your delivery policy. Charges are managed separately.</p>
      {toggle('suggestions','Suggested products')}
    </>}
    {section===shoppingSections[2]&&<>
      <label className="flex items-center gap-2"><input type="checkbox" checked={v.home.search} onChange={e=>header({search:e.target.checked})}/>Search bar</label>
      <label className="block text-xs">Header placeholder<input className={input} maxLength={50} value={v.home.placeholder} onChange={e=>header({placeholder:e.target.value})}/></label>
      {toggle('trending','Trending searches')}{text('terms','Trending terms · comma separated',250)}
      {toggle('autocomplete','Search suggestions')}{toggle('history','Recent searches')}
      <p className="text-xs text-slate-500">Recent searches stay on the customer’s device when enabled.</p>
    </>}
    {section===shoppingSections[3]&&<>
      {toggle('badges','Show badges')}{select('style','Badge style',['Pill','Rectangle','Outline'])}
      {Object.entries(badges).map(([key,label])=><div key={key} className="flex flex-wrap justify-between items-center gap-2">
        {toggle(key,label)}
        <input type="color" aria-label={label+' color'} value={s[key+'Color']} onChange={e=>patch(key+'Color',e.target.value)}/>
      </div>)}
      {number('limit','Limited stock at or below · units',4)}
    </>}
    {section===shoppingSections[4]&&<>
      {select('position','Unavailable product placement',['Keep','Last','Hide'])}
      {toggle('grey','Grey out image')}{text('unavailable','Out of stock label')}
      {toggle('notify','Show Notify Me')}{text('notifyLabel','Notify Me label')}
      <p className="text-xs text-slate-500">Hidden items have no button. Restock alerts require the updated Android app, sign-in and notification permission.</p>
    </>}
  </div>;
}

export function ShoppingPreview({section,v,brand,accent,ink}){
  const s=v.shopping;
  const [slide,setSlide]=useState(0);
  const [quantity,setQuantity]=useState(1);
  const [query,setQuery]=useState('');
  const subtotal=quantity*149;
  const matches=[...new Set([...terms(s),'Apples','Milk','Mint','Rice'])].filter(x=>x.toLowerCase().includes(query.trim().toLowerCase()));
  const order=s.position==='Hide'?[0,2]:s.position==='Last'?[0,2,1]:[0,1,2];
  return <div className="space-y-3 p-3 text-xs">
    {section===shoppingSections[0]&&<>
      <div className="grid place-items-center rounded-xl" style={{...accent,aspectRatio:s.gallery==='Wide'?'16/9':'1'}}>
        <Apple size={s.slider&&slide?84:52}/>
      </div>
      {s.slider&&<div className="flex justify-center gap-2">{[0,1].map(i=><button key={i} type="button" aria-label={'Image '+(i+1)}
        className="p-2 rounded-lg border" style={slide===i?brand:{}} onClick={()=>setSlide(i)}>{i?'Detail':'Front'}</button>)}</div>}
      <strong className="block text-base">Fresh apples · ₹149</strong>
      {s.rating&&<p>★ 4.8 · 32 ratings</p>}
      {s.description&&<p>Crisp, juicy apples · 1 kg</p>}
      {s.add&&<div style={brand} className="rounded-lg text-center p-2">{s.addLabel}</div>}
      {s.buy&&<div style={accent} className="rounded-lg text-center p-2">{s.buyLabel}</div>}
    </>}
    {section===shoppingSections[1]&&<>
      <strong className="text-base">Your cart · ₹{subtotal}</strong>
      <div className="flex items-center justify-between"><Apple/> Apples
        <button type="button" className="p-2" disabled={quantity===1} onClick={()=>setQuantity(quantity-1)}>−</button>{quantity}
        <button type="button" className="p-2" onClick={()=>setQuantity(quantity+1)}>+</button></div>
      {s.savings&&<p className="rounded-lg p-2" style={accent}>{s.savingText.replaceAll('{amount}','₹'+quantity*20)}</p>}
      {s.progress&&s.threshold>0&&<div>{subtotal>=s.threshold?'Free delivery unlocked':'₹'+(s.threshold-subtotal)+' away from free delivery'}
        <progress className="w-full" style={{accentColor:brand.background}} max={s.threshold} value={Math.min(s.threshold,subtotal)}/></div>}
      {s.suggestions&&<div className="border-t pt-3"><strong>Pairs well with</strong><p className="mt-2">Milk · ₹32</p></div>}
    </>}
    {section===shoppingSections[2]&&(!v.home.search?<p>Search is off</p>:<>
      <label className="flex items-center gap-2 border rounded-lg p-2"><Search size={16}/><input className="min-w-0 w-full bg-transparent" aria-label="Try search"
        value={query} placeholder={v.home.placeholder} onKeyDown={e=>{if(e.key==='Enter')e.preventDefault();}} onChange={e=>setQuery(e.target.value)}/></label>
      {query&&s.autocomplete&&<p>{matches.join(' · ')||'No suggestions'}</p>}
      {!query&&s.trending&&<><strong className="block">Trending</strong><div className="flex gap-1 flex-wrap">{terms(s).map((x,i)=>
        <button type="button" key={i} style={accent} className="p-2 rounded-xl max-w-full" onClick={()=>setQuery(x)}>{x}</button>)}</div></>}
      {!query&&s.history&&<p>Recent · Bread · Bananas</p>}
    </>)}
    {section===shoppingSections[3]&&<>
      <strong className="block">Product badge samples</strong>
      {s.badges&&Object.entries(badges).filter(([k])=>s[k]).map(([key,label],i)=>{
        const color=s[key+'Color'];
        const [name,Icon]=samples[i%3];
        return <div key={key} className="rounded-xl border p-2 flex flex-wrap gap-2 items-center">
          <Icon size={24}/>{name}
          <span className="px-2 py-1" style={{borderRadius:s.style==='Pill'?99:4,background:s.style==='Outline'?'white':color,color:s.style==='Outline'?color:ink(color),border:'1px solid '+color}}>
            {label}{key==='limited'?' · ≤ '+s.limit:''}</span></div>;
      })}
      {(!s.badges||!Object.keys(badges).some(k=>s[k]))&&<p>Badges hidden</p>}
    </>}
    {section===shoppingSections[4]&&order.map(i=>{
      const [name,Icon]=samples[i];
      return <div key={name} className="border rounded-lg p-2 flex items-center flex-wrap gap-2">
        <span style={{...accent,filter:i===1&&s.grey?'grayscale(1)':'none'}} className="p-2 rounded-lg"><Icon/></span>
        <strong>{name}</strong>{i===1?<><span>{s.unavailable}</span>{s.notify&&<span className="p-1 rounded" style={brand}>{s.notifyLabel}</span>}</>:<span>In stock</span>}
      </div>;
    })}
  </div>;
}

import React from 'react';

const defaults={brand_shape:'Circle',category_shape:'Rounded',subcategory_shape:'Rounded'};
export default function DefaultImageShapes({value,onChange}){
  return <details className="space-y-3 rounded-lg border p-3">
    <summary className="cursor-pointer font-semibold">Default image shapes</summary>
    <p className="my-2 text-xs text-slate-600">Used when a card has no Android shape override. Existing defaults remain unchanged until you edit them.</p>
    {[['brand_shape','Brand'],['category_shape','Category'],['subcategory_shape','Subcategory']].map(([key,label])=>
      <label className="mb-2 block text-xs" key={key}>{label}
        <select className="mt-1 block w-full rounded border bg-white p-2" value={value[key]||defaults[key]}
          onChange={e=>onChange({[key]:e.target.value})}>
          {['Circle','Rounded','Square'].map(shape=><option key={shape}>{shape}</option>)}
        </select>
      </label>)}
  </details>;
}

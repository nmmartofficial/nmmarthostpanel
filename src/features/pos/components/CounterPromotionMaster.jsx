import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import CounterDialog from './CounterDialog.jsx';
import { getCartUnitPrice } from '../../../utils/pos/calculations.js';
import './counterPromotionMaster.css';

const labels={
  scheme:'Scheme Master Amount',
  happy:'Happy Hours',
  bogo:'Buy X Get Y',
  mapping:'Item Rate Mapping'
};
const notices={
  scheme:'Amount schemes are not connected to billing. You can preview the form without saving or activating a scheme.',
  happy:'Happy Hours schedules are not connected to billing. Time and rates entered here are not saved or applied.',
  bogo:'This form previews buy and free items from Item Master. Saving separate free-item offers is not connected. Use Offer Master for the existing same-item offers.',
  mapping:'Quantity-based rate mapping is not connected. The catalog prices shown here are not changed.'
};
const normalize = v=>String(v ?? '').trim().toLowerCase();
const active = row=>row.is_deleted !== true && !['false','inactive','0'].includes(normalize(row.is_active));

export function ProductLookup({label,catalog,value,onSelect}) {
  const [query,setQuery]=useState('');
  const [open,setOpen]=useState(false);
  const field=useId();
  const hits=useMemo(()=>{
    const key=normalize(query);
    return key ? catalog.filter(p=>normalize(p.name || p.itname).includes(key) || normalize(p.barcode).includes(key))
      .sort((a,b)=>Number(normalize(b.barcode)===key)-Number(normalize(a.barcode)===key)).slice(0,15) : [];
  },[catalog,query]);
  const choose=row=>{onSelect(row);setOpen(false);setQuery('');};
  return <div className="counter-promo-lookup">
    <label htmlFor={field}>{label}</label>
    <input id={field} autoComplete="off" value={open?query:(value?.name || value?.itname || '')}
      placeholder="Search Item Master by name or barcode"
      onFocus={()=>{setOpen(true);setQuery('');}}
      onChange={e=>{setOpen(true);setQuery(e.target.value);}}
      onBlur={e=>{if(!e.currentTarget.parentElement.contains(e.relatedTarget))setOpen(false);}}
      onKeyDown={e=>{
        if(e.key==='Enter' && hits.length>0) {e.preventDefault();choose(hits[0]);}
        if(e.key==='Escape' && open) {e.preventDefault();e.stopPropagation();setOpen(false);}
      }} />
    {open && query && <ul aria-label={label+' results'}>{hits.length ? hits.map(row=><li key={row.id}>
      <button type="button" onClick={()=>choose(row)}>{row.name || row.itname} <small>{row.barcode||'No barcode'}</small></button>
    </li>) : <li>No matching active item</li>}</ul>}
  </div>;
}

const rate = product => {
  const saved=getCartUnitPrice(product);
  return Number.isFinite(saved) && saved>0 ? saved.toFixed(2) : '—';
};

function RuleTable({kind,rules,onSelect,selected}) {
  const heading=kind==='scheme'?['Amount']:kind==='happy'?['Name','Start Time','End Time']:kind==='mapping'?['Item Name']:['Item Name','Barcode','Qty'];
  return <div className="counter-promo-table"><table aria-label={labels[kind]+' list'}>
    <thead><tr>{heading.map(x=><th scope="col" key={x}>{x}</th>)}</tr></thead>
    <tbody>{rules.map(({rule,product})=><tr key={rule.id}>
      <td><button type="button" aria-pressed={String(selected?.rule.id)===String(rule.id)} onClick={()=>onSelect({rule,product})}>{product.name || product.itname}</button></td>
      {kind!=='mapping' && <><td>{product.barcode||'—'}</td><td>{rule.buy_qty}</td></>}
    </tr>)}</tbody>
  </table>{!rules.length && kind==='bogo' && <p>No matching saved same-item offers.</p>}</div>;
}

export default function CounterPromotionMaster({kind,products=[],offers=[],currentUser,setActiveTab,isAllowed,dataReady}) {
  const [selected,setSelected]=useState(null),[filter,setFilter]=useState(''),[editor,setEditor]=useState(false);
  const [item,setItem]=useState(null),[free,setFree]=useState(null);
  const buyInput=useRef(null);
  const owns=row=>String(row.tenant_id)===String(currentUser?.tenant_id) &&
    String(row.company_code)===String(currentUser?.company_code) && Boolean(currentUser?.company_code);
  const catalog=products.filter(row=>owns(row)&&active(row));
  const byId=new Map(catalog.map(p=>[String(p.id),p]));
  const saved=kind==='bogo' ? offers.flatMap(rule=>{
    const row=byId.get(String(rule.applies_to_id));
    return owns(rule) && normalize(rule.offer_type)==='bogo' && normalize(rule.applies_to_type)==='product' &&
      row && Number(rule.buy_qty)>0 && Number(rule.get_qty)>0 &&
      [row.name||row.itname,row.barcode].some(value=>normalize(value).includes(normalize(filter))) ? [{rule,product:row}] : [];
  }) : [];
  // A catalog item is not a saved mapping. Until the mapping store is
  // connected, leave both grids empty; the catalog is for the New form only.
  const chosen=saved.find(entry=>String(entry.rule.id)===String(selected?.rule.id));
  const open=()=>{setItem(null);setFree(null);setEditor(true);};
  useEffect(()=>{if(kind==='bogo' && !editor) buyInput.current?.focus();},[kind,editor]);
  return <section className="counter-promo" aria-label={labels[kind]}>
    <header><h2>{labels[kind]}</h2>{(kind==='bogo'||kind==='mapping') && <label>{kind==='bogo'?'Buy Name':'Name'} <input ref={buyInput} value={filter} onChange={e=>setFilter(e.target.value)} /></label>}</header>
    <p role="status">{notices[kind]}</p>
    <RuleTable kind={kind} rules={saved} onSelect={setSelected} selected={chosen} />
    <div className="counter-promo-table"><h3>Details</h3>
      <table aria-label="Scheme item details">
        <thead><tr>{['Item Name',...(kind==='mapping'?['Qty','Rate','Dis.%']:['Barcode',kind==='bogo'?'Qty':'Rate'])].map(x=><th key={x} scope="col">{x}</th>)}</tr></thead>
        <tbody>{chosen && <tr><td>{chosen.product.name||chosen.product.itname}</td><td>{chosen.product.barcode||'—'}</td><td>{kind==='mapping'?'—':chosen.rule.get_qty}</td>{kind==='mapping' && <><td>—</td><td>—</td></>}</tr>}</tbody>
      </table>
    </div>
    <footer>
      {kind!=='mapping' && isAllowed?.('Offers') && <button type="button" onClick={()=>setActiveTab('Offers')}>Open Offer Master</button>}
      <button type="button" onClick={open}>New</button><button type="button" disabled>Edit</button>
      {kind!=='mapping' && <button type="button" disabled>Print</button>}<button type="button" disabled>Delete</button>
      <button type="button" onClick={()=>setActiveTab('Dashboard')}>Exit</button>
    </footer>
    {editor && <CounterDialog title={labels[kind]+' · New (preview)'} wide onClose={()=>setEditor(false)}>
      <div className="counter-promo-form">
        {kind==='scheme' && <label>Amount <input type="number" min="0" step="0.01" /></label>}
        {kind==='happy' && <div className="counter-promo-form-row"><label>Name <input maxLength={60} /></label>
          <label>Start Time (IST) <input type="time" /></label><label>End Time (IST) <input type="time" /></label>
          <label>Status <select defaultValue="inactive"><option value="inactive">Inactive</option><option value="active">Active</option></select></label></div>}
        {!dataReady && <p role="status">Item Master data is not available yet.</p>}
        <div className="counter-promo-form-row">
          <ProductLookup label={kind==='bogo'?'Buy Item':'Item'} catalog={catalog} value={item} onSelect={setItem}/>
          {(kind==='bogo'||kind==='scheme') && <label>Qty <input type="number" min="1" step="1" /></label>}
          {(kind==='scheme'||kind==='happy') && <label>Rate (catalog) <output>{item?rate(item):'—'}</output></label>}
          {kind==='happy' && <label>Offer Rate <input type="number" min="0" step="0.01" /></label>}
        </div>
        {(kind==='bogo'||kind==='scheme') && <div className="counter-promo-form-row">
          <ProductLookup label="Free Item" catalog={catalog} value={free} onSelect={setFree}/>
          <label>Free Qty <input type="number" min="1" step="1" /></label>
          {kind==='scheme' && <label>Rate (catalog) <output>{free?rate(free):'—'}</output></label>}
        </div>}
        {kind==='mapping' && <table aria-label="Rate tiers preview"><thead><tr>
          <th scope="col">Qty</th><th scope="col">Rate</th><th scope="col">Discount %</th>
        </tr></thead><tbody>{Array.from({length:5},(_,index)=><tr key={index}>
          <td><input aria-label={`Qty tier ${index+1}`} type="number" min="1" /></td>
          <td><input aria-label={`Rate tier ${index+1}`} type="number" min="0" step="0.01" /></td>
          <td><input aria-label={`Discount tier ${index+1}`} type="number" min="0" max="100" step="0.01" /></td>
        </tr>)}</tbody></table>}
        <p role="status">Preview only. Save is not connected.</p>
        <div className="counter-promo-form-actions">
          {(kind==='bogo'||kind==='scheme') && <button type="button" onClick={()=>setFree(null)} disabled={!free}>Delete Row</button>}
          <button type="button" disabled>Save</button>
          <button type="button" onClick={()=>setEditor(false)}>{kind==='mapping'?'Cancel':'Close'}</button>
        </div>
      </div>
    </CounterDialog>}
  </section>;
}

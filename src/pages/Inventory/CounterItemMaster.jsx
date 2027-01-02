import React, { useEffect, useRef, useState } from 'react';
import { ITEM_MASTER_ROW_HEIGHT, itemMasterScrollWindow } from './itemMasterScrollWindow.js';
import CounterItemSearch from './CounterItemSearch.jsx';
import { firstStoredNumber, itemMasterStoredValues } from './itemMasterDisplay.js';
import { getCartUnitPrice } from '../../utils/pos/calculations.js';
import './counterItemMaster.css';

const value = (x) => x === null || x === undefined || x === '' ? '—' : x;
const columns = ['Item Name','Item Code','HSN Code','MRP','Item Rate','GST %','Disc %','Min Stk','POS Rate'];

export default function CounterItemMaster({
  products, selected, select, searchTerm, setSearchTerm, knownBarcodes, categories, category, setCategory,
  subcategories, subcategory, setSubcategory, photo, setPhoto, inactive, setInactive,
  create, edit, barcode, remove, restore, exportRows, importControl, exit
}) {
  const grid = useRef(null);
  const [scrollTop,setScrollTop] = useState(0);
  const [height,setHeight] = useState(500);
  const total=products.length;
  const slice=itemMasterScrollWindow(total,scrollTop,height);
  useEffect(()=>{
    const node=grid.current;
    const measure=()=>setHeight(node.clientHeight);
    const observer=new ResizeObserver(measure);
    measure();
    observer.observe(node);
    return ()=>observer.disconnect();
  },[]);
  useEffect(()=>{
    grid.current.scrollTop=0;
    setScrollTop(0);
  },[searchTerm,category,subcategory,photo,inactive]);
  const spacer=height=>height>0 && <tr className="counter-items-spacer" aria-hidden="true">
    <td colSpan={columns.length} style={{height}} />
  </tr>;
  return <section className="counter-item-master" aria-label="Item Master"
    onKeyDown={(event)=>{
      if (!event.altKey || event.ctrlKey || event.metaKey || event.repeat) return;
      const key=event.key.toLowerCase();
      const run={n:create,e:!inactive&&selected?()=>edit(selected):null,d:!inactive&&selected?()=>remove(selected):null,x:exit}[key];
      if (!run) return;
      event.preventDefault(); event.stopPropagation(); run();
    }}>
    <header className="counter-items-title"><h1>Item Master</h1><button type="button" onClick={exit} aria-label="Close Item Master">×</button></header>
    <div className="counter-items-filters">
      <CounterItemSearch searchTerm={searchTerm} setSearchTerm={setSearchTerm} knownBarcodes={knownBarcodes} />
      <label>Main Category<select value={category} onChange={e=>setCategory(e.target.value)}><option value="">All</option>
        {categories.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}
      </select></label>
      <label>Sub Category<select value={subcategory} onChange={e=>setSubcategory(e.target.value)}><option value="">All</option>
        {subcategories.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}
      </select></label>
      <label>Photo status<select value={photo} onChange={e=>setPhoto(e.target.value)}>
        <option value="">All</option><option value="yes">With photo</option><option value="no">No photo</option>
      </select></label>
      <label>Status<select value={inactive?'inactive':'active'} onChange={e=>void setInactive(e.target.value==='inactive')}>
        <option value="active">Active</option><option value="inactive">Recycle Bin</option>
      </select></label>
    </div>
    <div className="counter-items-body">
      <div className="counter-items-grid" ref={grid} tabIndex={0} role="region" aria-label="Scrollable item list"
        onScroll={event=>setScrollTop(event.currentTarget.scrollTop)}>
        <table aria-label="Item Master list" aria-rowcount={total+1} style={{'--counter-item-row-height': `${ITEM_MASTER_ROW_HEIGHT}px`}}>
          <thead><tr aria-rowindex={1}>{columns.map(label=><th scope="col" key={label}>{label}</th>)}</tr></thead>
          <tbody>
            {spacer(slice.before)}
            {products.slice(slice.start,slice.end).map((product,index)=>{
              const {name,hsn,gst,discount}=itemMasterStoredValues(product);
              const itemCode=product.item_code ?? product.barcode ?? product.sku;
              const cells=[itemCode,hsn,firstStoredNumber(product.mrp),firstStoredNumber(product.sale_rate, product.onlinerate),
                gst,discount,firstStoredNumber(product.low_stock_threshold,product.min_stock),getCartUnitPrice(product)];
              const active=String(selected?.id)===String(product.id);
              return <tr key={product.id} aria-rowindex={slice.start+index+2} className={active?'counter-items-selected':undefined} onClick={()=>select(product.id)}
                onDoubleClick={()=>{if (!inactive) edit(product);}}>
                <td><button type="button" aria-pressed={active} onClick={()=>select(product.id)} title={name}>{name}</button></td>
                {cells.map((cell,index)=><td key={columns[index+1]} title={String(value(cell))}>{value(cell)}</td>)}
              </tr>;
            })}
            {spacer(slice.after)}
            {!products.length && <tr><td colSpan={columns.length} className="counter-items-empty">No matching items</td></tr>}
          </tbody>
        </table>
      </div>
      <aside className="counter-items-actions" aria-label="Item Master actions">
        <button type="button" onClick={create}>New</button>
        <button type="button" disabled={!selected||inactive} onClick={()=>edit(selected)}>Edit</button>
        <button type="button" disabled={!selected?.barcode} onClick={()=>barcode(selected)}>Barcode</button>
        {inactive ? <button type="button" disabled={!selected} onClick={()=>restore(selected)}>Restore</button>
          : <button type="button" disabled={!selected} onClick={()=>remove(selected)}>Delete</button>}
        <button type="button" disabled={!total} onClick={()=>exportRows(false)}>Excel View</button>
        <button type="button" disabled={!total} onClick={()=>exportRows(true)}>Excel by Code</button>
        <button type="button" disabled title="Closing-date stock export is not connected">Excel by Closing</button>
        <div className="counter-items-import">{importControl}</div>
        <button type="button" onClick={exit}>Exit</button>
        <p>Total Item <strong>{total.toLocaleString('en-IN')}</strong></p>
      </aside>
    </div>
    <footer className="counter-items-footer">
      <span>New Alt+N · Edit Alt+E · Delete Alt+D · Exit Alt+X</span>
      <span>{total.toLocaleString('en-IN')} items · Scroll to see more</span>
    </footer>
  </section>;
}

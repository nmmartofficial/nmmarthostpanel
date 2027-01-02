import React,{useEffect,useMemo,useState} from 'react';
import {supabase} from '../../supabase';
import {dayKey} from '../../utils/reporting';
import CounterDialog from '../../features/pos/components/CounterDialog';
import PurchaseEntryView from './PurchaseEntryView';
import './counterPurchase.css';

const value = x => x == null || x === '' ? '—' : String(x);
const money = x => x == null || x === '' || !Number.isFinite(Number(x)) ? '—' : Number(x).toFixed(2);
const savedColumns=['Item Name','Item Code','Batch No','Exp','Qty','Rate','GST %','GST Amt','Amount'];
const lineCells=line=>[line.product_name_snapshot,line.barcode_snapshot,line.batch_number,line.expiry_date,line.quantity,money(line.rate),line.gst_percent,money(line.gst_amount),money(line.total)];

function printPurchase(purchase, party, lines) {
  const page=window.open('', '_blank', 'popup,width=900,height=700');
  if(!page)throw Error('Allow popups to print the saved purchase.');
  page.opener=null;
  const doc=page.document;
  doc.title='NM Mart · Purchase '+value(purchase.invoice_number);
  const add=(parent,tag,txt)=>{
    const node=doc.createElement(tag);node.textContent=txt;parent.appendChild(node);return node;
  };
  add(doc.head,'style','body{font:14px Arial;margin:20px}table{border-collapse:collapse;width:100%}th,td{border:1px solid #888;padding:4px;text-align:left}');
  add(doc.body,'h1','NM Mart · Saved Purchase');
  add(doc.body,'p','Bill '+value(purchase.invoice_number)+' · '+value(purchase.invoice_date)+' · '+value(party)+' · ₹'+money(purchase.total_amount));
  const table=add(doc.body,'table','');
  const header=add(table,'tr','');savedColumns.forEach(c=>add(header,'th',c));
  lines.forEach(line=>{const row=add(table,'tr','');lineCells(line).forEach(cell=>add(row,'td',value(cell)));});
  page.focus();page.print();
}

export default function CounterPurchaseWorkspace(props) {
  const {purchases=[],accounts=[],currentUser,isAllowed,setActiveTab,reportZone,purchaseDraftIds=[]}=props;
  const today=dayKey(new Date(),reportZone);
  const [filter,setFilter]=useState({from:today,to:today,number:'',party:''});
  const [selection,setSelection]=useState(null),[detail,setDetail]=useState(null);
  const [editing,setEditing]=useState(Boolean(purchaseDraftIds.length)),[busy,setBusy]=useState(false),[dirty,setDirty]=useState(false);
  const [printError,setPrintError]=useState('');
  const tenant=currentUser?.tenant_id, company=currentUser?.company_code;
  const role=String(currentUser?.role||'').toLowerCase();
  const canManage=['admin','super_admin','manager'].includes(role);
  const parties=useMemo(()=>new Map(accounts.filter(a=>String(a.tenant_id)===String(tenant)&&a.company_code===company)
    .map(a=>[String(a.id),a.name])),[accounts,tenant,company]);
  const scope=purchases.filter(row=>Boolean(company)&&tenant!=null&&String(row.tenant_id)===String(tenant)&&row.company_code===company&&!row.is_deleted);
  const visible=scope.filter(row=>
    (!filter.from||row.invoice_date>=filter.from)&&(!filter.to||row.invoice_date<=filter.to)&&
    (!filter.party||String(row.supplier_id)===filter.party)&&
    value(row.invoice_number).toLowerCase().includes(filter.number.trim().toLowerCase())
  ).sort((a,b)=>String(b.invoice_date).localeCompare(String(a.invoice_date))||Number(b.id)-Number(a.id));
  const selected=visible.find(row=>row.id===selection);
  const picked=selected?.id;
  useEffect(()=>{
    if(!picked||!canManage||!tenant||!company)return undefined;
    let active=true;
    supabase.from('purchase_items').select('id,product_name_snapshot,barcode_snapshot,batch_number,expiry_date,quantity,rate,gst_percent,gst_amount,total')
      .eq('tenant_id',tenant).eq('company_code',company).eq('purchase_id',picked).order('id')
      .then(({data,error})=>{if(active)setDetail({picked,lines:data??[],error:Boolean(error)});},
        ()=>{if(active)setDetail({picked,lines:[],error:true});});
    return ()=>{active=false;};
  },[picked,canManage,tenant,company]);
  const known=picked!=null&&detail?.picked===picked&&!detail.error;
  const close=()=>{
    if(busy)return;
    if(dirty&&!window.confirm('Discard this unsaved purchase?'))return;
    setEditing(false);setDirty(false);
  };
  const updateFilter=(field,v)=>{setSelection(null);setDetail(null);setPrintError('');setFilter(prev=>({...prev,[field]:v}));};
  return <section className="counter-purchase" aria-label="Purchase Entry">
    <div className="counter-purchase-filters">
      <h2>Purchase</h2>
      <label>Bill No. <input value={filter.number} onChange={e=>updateFilter('number',e.target.value)}/></label>
      <label>Party <select value={filter.party} onChange={e=>updateFilter('party',e.target.value)}>
        <option value="">All</option>
        {[...new Set(scope.map(row=>String(row.supplier_id)))].filter(id=>parties.has(id)).map(id=><option key={id} value={id}>{parties.get(id)}</option>)}
      </select></label>
      <label>Department <select disabled title="Department is not saved on these purchase bills"><option>All</option></select></label>
      <label>Series <select disabled title="Series is not saved on these purchase bills"><option>All</option></select></label>
      <label>From <input type="date" value={filter.from} onChange={e=>updateFilter('from',e.target.value)}/></label>
      <label>To <input type="date" value={filter.to} onChange={e=>updateFilter('to',e.target.value)}/></label>
    </div>
    <div className="counter-purchase-grid"><table aria-label="Saved purchase bills">
      <thead><tr>{['Bill No.','Bill Date','Party','Bill Amount','Department'].map(v=><th scope="col" key={v}>{v}</th>)}</tr></thead>
      <tbody>{visible.map(row=><tr key={row.id} data-selected={picked===row.id} onClick={()=>{if(row.id!==picked){setDetail(null);setPrintError('');setSelection(row.id);}}}>
        <td><button aria-pressed={picked===row.id} type="button">{value(row.invoice_number)}</button></td><td>{value(row.invoice_date)}</td>
        <td>{value(parties.get(String(row.supplier_id)))}</td><td>{money(row.total_amount)}</td><td>—</td>
      </tr>)}</tbody>
    </table>
    {!visible.length&&<p>{props.loading?'Loading purchases…':'No saved purchase bills in this range.'}</p>}
    </div>
    <div className="counter-purchase-detail"><h3>Details{selected?' · '+value(selected.invoice_number):''}</h3>
      <div className="counter-purchase-grid"><table aria-label="Saved purchase items">
        <thead><tr>{savedColumns.map(v=><th scope="col" key={v}>{v}</th>)}</tr></thead>
        <tbody>{known&&detail.lines.map(line=><tr key={line.id}>{lineCells(line).map((cell,i)=><td key={i}>{value(cell)}</td>)}</tr>)}</tbody>
      </table>
      {picked&&!canManage&&<p>Purchase item details require authorized store staff.</p>}
      {picked&&canManage&&detail?.picked!==picked&&<p role="status">Loading saved items…</p>}
      {picked&&detail?.picked===picked&&detail.error&&<p role="alert">Could not load saved items. Select the bill again after changing a filter.</p>}
      {printError&&<p role="alert">{printError}</p>}
      </div>
    </div>
    <footer className="counter-purchase-actions">
      <button type="button" disabled={!canManage} onClick={()=>setEditing(true)}>New</button>
      <button type="button" disabled title="Saved purchases are read-only here">Edit</button>
      <button type="button" disabled={!known||!detail.lines.length} onClick={()=>{try{printPurchase(selected,parties.get(String(selected.supplier_id)),detail.lines);}catch(e){setPrintError(e.message);}}}>Print</button>
      <button type="button" disabled={!isAllowed('Purchase')} onClick={()=>setActiveTab('Purchase')}>Report</button>
      <button type="button" disabled title="No direct deletion of posted purchases">Delete On Server</button>
      <button type="button" disabled title="No direct deletion of posted purchases">Delete</button>
      <button type="button" onClick={()=>setActiveTab('Dashboard')}>Exit</button>
    </footer>
    {editing&&canManage&&<CounterDialog title="Purchase · New" wide onClose={close}>
      <PurchaseEntryView {...props} compactPOS onClose={close} onBusyChange={setBusy} onDirtyChange={setDirty}/>
    </CounterDialog>}
  </section>;
}

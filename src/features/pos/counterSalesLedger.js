import {dayKey,shiftDay} from '../../utils/reporting.js';

export const canViewCounterLedger = user =>
  ['admin','super_admin','manager'].includes(String(user?.role || '').toLowerCase())
  && user?.tenant_id != null && Boolean(user?.company_code);

// PostgreSQL numeric values may arrive as strings. Preserve missing values.
export function toPaise(value) {
  if (value == null || String(value).trim() === '' || !/^-?\d+(\.\d+)?$/.test(String(value))) return null;
  const n = Math.round((Number(value) + Number.EPSILON) * 100);
  return Number.isSafeInteger(n) ? n : null;
}

export function ledgerWindow(from,to) {
  if (!from || !to || dayKey(from)!==from || dayKey(to)!==to || from>to) return null;
  if ((Date.parse(to)-Date.parse(from))/86400000 > 366) return null;
  return {start:from+'T00:00:00+05:30',end:shiftDay(to,1)+'T00:00:00+05:30'};
}

// Reconcile only persisted amounts. Missing historical values must never become zero.
export function reconcileBill(bill,order) {
  const sum=(key)=>bill.lines.length && bill.lines.every(line=>line[key]!=null)
    ? bill.lines.reduce((total,line)=>total+line[key],0) : null;
  const lineTotal=sum('total'), lineGst=sum('gst'), lineDiscount=sum('discount');
  const delivery=toPaise(order.delivery_charge), round=toPaise(order.round_off);
  const difference=(actual,expected)=>actual==null || expected==null ? null : actual-expected;
  const checks={
    total:difference(bill.total,lineTotal==null || delivery==null || round==null ? null : lineTotal+delivery+round),
    gst:difference(bill.gst,lineGst),
    discount:difference(bill.discount,lineDiscount)
  };
  const values=Object.values(checks);
  const status=values.some(n=>n!=null && n!==0)?'Mismatch':values.some(n=>n==null)?'Incomplete':'Matched';
  return {status,checks};
}

const saleLineKey = line => JSON.stringify([String(line.order_id),String(line.id)]);
const savedText = value => typeof value === 'string' ? value.trim() : '';
const soldQuantity = value => value != null && /^\d+(?:\.\d{1,3})?$/.test(String(value))
  && Number.isFinite(Number(value)) && Number(value)>0 ? Number(value) : null;
function addSoldProduct(products, orderId, item) {
  const barcode=savedText(item.barcode);
  const key=item.productId != null ? 'product:'+item.productId : barcode ? 'barcode:'+barcode
    : 'line:'+JSON.stringify([orderId,item.id]);
  const row=products.get(key) ?? {id:key,productId:item.productId, name:item.name,
    barcode:barcode||null,barcodeConflict:false,quantity:0,total:0,incomplete:false, bills:new Set()};
  if (barcode && row.barcode && row.barcode!==barcode) {row.barcodeConflict=true; row.barcode=null;}
  else if (barcode && !row.barcodeConflict) row.barcode=barcode;
  row.bills.add(orderId);
  row.quantity+=item.quantity??0;
  if (item.total==null || item.quantity==null) row.incomplete=true;
  else row.total+=item.total;
  products.set(key,row);
}
const finishProducts = products => [...products.values()].map(({bills,...row})=>({...row,bills:bills.size}))
  .sort((a,b)=>b.quantity-a.quantity||a.name.localeCompare(b.name)||a.id.localeCompare(b.id));

const tenderKinds = ['cash','upi','card','return_credit','wallet'];
const tenderLabel = {cash:'Cash',upi:'UPI',card:'Card',return_credit:'Return Store Credit',wallet:'Wallet',
  'Customer udhaar':'Udhaar',Split:'Split',Unreconciled:'Unreconciled',Zero:'Zero-value bill'};
export const paymentTenderLabel = key => tenderLabel[key] ?? key;
export function classifySavedPayment(bill,status) {
  const invalid = {mode:'Unreconciled',parts:null};
  if (!Number.isSafeInteger(bill.total) || bill.total<0 || !bill.tenders ||
      !['paid','credit'].includes(status)) return invalid;
  const cents=value=>/^\d+(?:\.\d{1,2})?$/.test(String(value??''))?toPaise(value):null;
  const parts=Object.fromEntries(tenderKinds.map(key=>[key,cents(
    (key==='wallet' || (status==='credit'&&key==='return_credit'))?bill.tenders[key]??0:bill.tenders[key]
  )]));
  if (Object.values(parts).some(n=>n==null)) return invalid;
  const cashTendered=cents(bill.tenders.cash_tendered), cashChange=cents(bill.tenders.cash_change);
  if ((bill.tenders.cash_tendered!=null || bill.tenders.cash_change!=null) &&
      (cashTendered==null || cashChange==null || cashTendered-cashChange!==parts.cash)) return invalid;
  const collected=Object.values(parts).reduce((a,b)=>a+b,0);
  if (!Number.isSafeInteger(collected)) return invalid;
  if (status==='credit') {
    if (bill.payment!=='credit' || parts.wallet || parts.return_credit || collected>=bill.total) return invalid;
    parts['Customer udhaar']=bill.total-collected;
  } else if (collected!==bill.total) return invalid;
  const used=Object.keys(parts).filter(key=>parts[key]>0);
  return {mode:used.length>1?'Split':used[0]??'Zero',parts};
}

export function summarizeCounterLedger(orders,lines) {
  const bills = new Map(), hsn = new Map(), items = new Map(), months = new Map(), payments = new Map(), paymentModes = new Map(), headers=new Map();
  const seen = new Set();
  for (const order of orders) {
    const status = String(order.order_status || order.status || '').toLowerCase();
    if (order.is_deleted || order.cancelled_at || ['cancelled','canceled','void','voided','failed'].includes(status)) continue;
    if (String(order.payment_status || '').toLowerCase() !== 'paid' &&
      !(order.payment_status === 'credit' && order.payment_method === 'credit')) continue;
    const day = dayKey(order.created_at);
    const id = String(order.id);
    if (!day || bills.has(id)) continue;
    headers.set(id,order);
    bills.set(id,{id,number:order.order_number || id,day,createdAt:order.created_at,
      cashier:order.cashier_admin_user_id ?? null,shift:order.cashier_shift_id ?? null,
      payment:order.payment_method || 'Unknown',total:toPaise(order.total_amount),
      discount:toPaise(order.discount),gst:toPaise(order.total_gst),cess:toPaise(order.cess_amount),
      tenders:order.tenders ?? null,lines:[],reconciliation:null});
  }
  for (const line of lines) {
    const bill=bills.get(String(line.order_id));
    const id=String(line.id);
    if (!bill || line.id == null || seen.has(saleLineKey(line))) continue;
    seen.add(saleLineKey(line));
    const total=toPaise(line.total), gst=toPaise(line.gst_amount);
    const rate=line.gst_percent == null || String(line.gst_percent).trim()==='' ? null : Number(line.gst_percent);
    const hsnCode=String(line.hsn_code_snapshot || '').trim() || null;
    const rawQty=line.quantity ?? line.qty;
    const qty=soldQuantity(rawQty);
    const item={id,productId:line.product_id ?? null,name:line.product_name || 'Unknown item',
      quantity:qty != null && Number.isFinite(qty) ? qty : null,hsn:hsnCode,
      gstRate:Number.isFinite(rate) ? rate : null,total,gst,
      barcode:line.pos_barcode || null,mrp:toPaise(line.pos_mrp),discount:toPaise(line.discount_amount),
      taxable:total != null && gst != null && bill.cess===0 && total >= gst ? total-gst : null};
    bill.lines.push(item);
    const hkey=JSON.stringify([item.hsn,item.gstRate]);
    const hr=hsn.get(hkey) || {hsn:item.hsn,rate:item.gstRate,quantity:0,total:0,gst:0,taxable:0,incomplete:false};
    hr.quantity+=item.quantity ?? 0;
    for (const key of ['total','gst','taxable']) {
      if (item[key] == null) hr.incomplete=true;
      else hr[key]+=item[key];
    }
    if (!item.hsn || item.gstRate == null || item.quantity == null) hr.incomplete=true;
    hsn.set(hkey,hr);
    addSoldProduct(items,bill.id,item);
  }
  for (const bill of bills.values()) {
    bill.reconciliation=reconcileBill(bill,headers.get(bill.id));
    const month=bill.day.slice(0,7);
    for (const [map,key] of [[months,month]]) {
      const row=map.get(key) || {key,bills:0,total:0,incomplete:false};
      row.bills++;
      if (bill.total == null) row.incomplete=true;
      else row.total+=bill.total;
      map.set(key,row);
    }
    const verdict=classifySavedPayment(bill,headers.get(bill.id)?.payment_status);
    bill.paymentEvidence=verdict;
    const mode=paymentModes.get(verdict.mode) ?? {key:verdict.mode,bills:0,total:0,incomplete:false};
    mode.bills++;
    if (!verdict.parts || !Number.isSafeInteger(mode.total+bill.total)) mode.incomplete=true;
    else mode.total+=bill.total;
    paymentModes.set(mode.key,mode);
    if (!verdict.parts) {
      const row=payments.get('Unreconciled') ?? {key:'Unreconciled',bills:0,total:0,incomplete:true};
      row.bills++;
      payments.set(row.key,row);
    } else for(const [key,amount] of Object.entries(verdict.parts)) {
      if (!amount) continue;
      const row=payments.get(key) ?? {key,bills:0,total:0,incomplete:false};
      row.bills++;
      if (!Number.isSafeInteger(row.total+amount)) row.incomplete=true;
      else row.total+=amount;
      payments.set(key,row);
    }
  }
  return {bills:[...bills.values()].sort((a,b)=>b.createdAt.localeCompare(a.createdAt)),
    hsn:[...hsn.values()],items:finishProducts(items),
    months:[...months.values()].sort((a,b)=>b.key.localeCompare(a.key)),payments:[...payments.values()],paymentModes:[...paymentModes.values()]};
}

// Catalog classifications are current master data, not historical bill snapshots.
export function summarizeCatalogGroups(lines, products, masters) {
  const result={brand:[],category:[],subcategory:[]};
  for(const kind of Object.keys(result)) {
    const groups=new Map(), seen=new Set();
    for(const line of lines) {
      if(line.id==null || line.order_id==null || seen.has(saleLineKey(line)))continue;
      seen.add(saleLineKey(line));
      const product=products.get(String(line.product_id));
      const ref=product?.[kind+'_id'];
      const key=!product?'unavailable':ref==null?'unassigned':String(ref);
      const name=key==='unavailable'?'Product unavailable':key==='unassigned'?'Unassigned':
        masters[kind]?.get(key)||'Unknown ID '+key;
      const row=groups.get(key)||{id:key,name,quantity:0,total:0,incomplete:false,bills:new Set(),products:new Map()};
      row.bills.add(String(line.order_id));
      const qty=soldQuantity(line.quantity??line.qty), amount=toPaise(line.total);
      addSoldProduct(row.products,String(line.order_id),{id:String(line.id),productId:line.product_id??null,
        name:line.product_name||'Unknown item',barcode:line.pos_barcode,quantity:qty,total:amount});
      if(qty==null)row.incomplete=true;
      else row.quantity+=qty;
      if(amount==null)row.incomplete=true;else row.total+=amount;
      groups.set(key,row);
    }
    result[kind]=[...groups.values()].map(({bills,products,...r})=>({...r,bills:bills.size,products:finishProducts(products)}))
      .sort((a,b)=>b.total-a.total||a.name.localeCompare(b.name));
  }
  return result;
}

async function loadCatalogGroups(db,user,lines,cancelled) {
  const readIds=async(table,columns,ids)=>{
    const rows=[];
    for(let i=0;i<ids.length;i+=100) {
      if(cancelled())throw new Error('Report cancelled');
      const {data,error}=await db.from(table).select(columns)
        .eq('tenant_id',user.tenant_id).eq('company_code',user.company_code).in('id',ids.slice(i,i+100));
      if(error||!Array.isArray(data))throw new Error('Catalog unavailable');
      rows.push(...data);
    }
    return rows;
  };
  const ids=[...new Set(lines.map(l=>l.product_id).filter(id=>id!=null).map(String))];
  const rows=await readIds('products','id,brand_id,category_id,subcategory_id',ids);
  const products=new Map(rows.map(p=>[String(p.id),p])), masters={};
  for(const [kind,table] of [['brand','brands'],['category','categories'],['subcategory','subcategories']]) {
    const refs=[...new Set(rows.map(p=>p[kind+'_id']).filter(id=>id!=null).map(String))];
    masters[kind]=new Map((await readIds(table,'id,name',refs)).map(r=>[String(r.id),r.name]));
  }
  return summarizeCatalogGroups(lines,products,masters);
}

export async function loadCounterLedger(db,user,from,to,cancelled=()=>false) {
  const window=ledgerWindow(from,to);
  if (!canViewCounterLedger(user) || !window) throw new Error('Report access or dates invalid');
  const scope={p_tenant_id:user.tenant_id,p_company_code:user.company_code};
  const call=async(name,args)=>{
    if (cancelled()) throw new Error('Report cancelled');
    const {data,error}=await db.rpc(name,{...scope,...args});
    if (error) throw error;
    return data;
  };
  const orders=[], lines=[];
  let before=null;
  while (!cancelled()) {
    const page=await call('pos_saved_bills',{p_from:from,p_to:to,p_search:'',p_before:before});
    if (!Array.isArray(page) || page.length>51) throw new Error('Invalid bill page');
    const batch=page.slice(0,50);
    for (let i=0;i<batch.length;i+=8) {
      const invoices=await Promise.all(batch.slice(i,i+8).map(row=>{
        if (!/^[1-9]\d*$/.test(String(row.id))) throw new Error('Invalid bill ID');
        return call('pos_saved_bill_invoice',{p_order_id:row.id});
      }));
      for (let j=0;j<invoices.length;j++) {
        const invoice=invoices[j], expected=batch[i+j].id;
        if (!invoice || String(invoice.id)!==String(expected) || !Array.isArray(invoice.items)) throw new Error('Incomplete invoice');
        orders.push(invoice);
        lines.push(...invoice.items.map(item=>({...item,order_id:invoice.id})));
      }
    }
    if (page.length<=50) {
      const summary=summarizeCounterLedger(orders,lines);
      try {
        const billed=new Set(summary.bills.map(b=>b.id));
        summary.catalogGroups=await loadCatalogGroups(db,user,lines.filter(l=>billed.has(String(l.order_id))),cancelled);
      }
      catch {summary.catalogGroups=null;}
      return summary;
    }
    const next=batch.at(-1)?.id;
    if (!/^[1-9]\d*$/.test(String(next)) || (before!=null && BigInt(next)>=BigInt(before))) throw new Error('Invalid bill cursor');
    before=next;
  }
  throw new Error('Report cancelled');
}

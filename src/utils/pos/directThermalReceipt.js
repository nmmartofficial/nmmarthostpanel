import { receiptNumber, receiptTimestamp, savedDiscountPercent, thermalTenderRows } from './thermalReceiptValues.js';

export const DIRECT_WIDTH = 576; // 72 mm printable area at 8 dots/mm on the 80 mm roll
const MAX_HEIGHT = 9600;
const PAD = 12;
const COLS = [115, 225, 335, 435, DIRECT_WIDTH - PAD];
const ENDPOINT = 'http://127.0.0.1:17882/v1/receipt';

const text = value => String(value ?? '').replace(/[\x00-\x1f\x7f]+/g, ' ').trim().slice(0, 300);
const fmt = (v, min = 2, max = 2) => receiptNumber(v)?.toLocaleString('en-IN', {
  minimumFractionDigits:min, maximumFractionDigits:max
}) ?? '—';
const money = v => receiptNumber(v) == null ? '—' : '₹' + fmt(v);

export function directReceiptRows(order, config) {
  if (!order?.order_number || order.id == null || !order.items?.length || receiptNumber(order.total_amount) == null) {
    throw new Error('Open a saved bill with all items before printing.');
  }
  const stamp = receiptTimestamp(order.created_at);
  const rows = [];
  const add = (v, kind='left') => { const t=text(v); if(t)rows.push([kind,t]); };
  const pair = (label, value) => rows.push(['pair',text(label),text(value)]);
  const rule = () => rows.push(['rule']);
  add(config?.shop_name || config?.store_name || 'NM Mart','title');
  add(config?.pos_receipt_address,'center');
  if(config?.pos_receipt_phone)add('Mob: '+config.pos_receipt_phone,'center');
  if(order.pos_seller_gstin)add('GSTIN: '+order.pos_seller_gstin,'center');
  if(order.pos_supply_state)add('Place of supply: '+(order.pos_supply_state==='09'?'Uttar Pradesh (09)':order.pos_supply_state),'center');
  rule();
  pair('Bill No.',order.order_number);
  if(stamp)pair('Date / time',stamp.date+' '+stamp.time);
  if(order.customer_name)add('Customer: '+order.customer_name);
  rule();
  rows.push(['cols','QTY','MRP','RATE','DISC%','AMT']);
  for(const item of order.items){
    add(item.product_name || item.name || 'Item','item');
    add(item.pos_barcode,'small');
    rows.push(['cols',fmt(item.quantity ?? item.qty,0,3),fmt(item.pos_mrp),fmt(item.rate ?? item.price),
      fmt(savedDiscountPercent(item),0,2),fmt(item.total)]);
  }
  rule();
  pair('Items',order.items.length);
  pair('Subtotal',money(order.subtotal));
  for(const [label,value] of [
    ['Discount',order.discount], ['Delivery',order.delivery_charge], ['CGST',order.cgst_amount],
    ['SGST',order.sgst_amount], ['IGST',order.igst_amount], ['CESS',order.cess_amount],
    ['Total GST',order.total_gst], ['Round off',order.round_off]
  ]) if(receiptNumber(value) && receiptNumber(value)!==0) pair(label,money(value));
  rule();
  rows.push(['total','NET PAYABLE',money(order.total_amount)]);
  for(const [label,value] of thermalTenderRows(order))pair(label,money(value));
  if(order.payment_method)pair('Pay mode',String(order.payment_method).toUpperCase());
  if(order.payment_status)pair('Payment',String(order.payment_status).toUpperCase());
  for(const [method,reference] of Object.entries(order.payment_references||{})) {
    if(['upi','card'].includes(method) && reference)pair(method.toUpperCase()+' ref',String(reference));
  }
  rule();
  add('Thank you! Visit again','center');
  return rows;
}

function wrap(ctx, line, maxWidth){
  const out=[];
  let pending='';
  for(const word of line.split(/\s+/)){
    const next=pending?pending+' '+word:word;
    if(ctx.measureText(next).width<=maxWidth){pending=next;continue;}
    if(pending){out.push(pending);pending='';}
    for(const c of word){
      if(pending && ctx.measureText(pending+c).width>maxWidth){out.push(pending);pending='';}
      pending+=c;
    }
  }
  if(pending)out.push(pending);
  return out;
}

export function directReceiptBitmap(order, config, makeCanvas = () => document.createElement('canvas')){
  const canvas=makeCanvas();
  canvas.width=DIRECT_WIDTH;canvas.height=MAX_HEIGHT;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  if(!ctx)throw new Error('This browser cannot render the direct-print receipt.');
  ctx.fillStyle='#fff';ctx.fillRect(0,0,DIRECT_WIDTH,MAX_HEIGHT);ctx.fillStyle='#000';
  ctx.textBaseline='top';
  let y=7;
  const fonts={
    title:'bold 34px Arial,sans-serif',center:'20px Arial,sans-serif',small:'17px Arial,sans-serif',
    item:'bold 21px Arial,sans-serif',left:'21px Arial,sans-serif',pair:'21px Arial,sans-serif',
    total:'bold 27px Arial,sans-serif',cols:'20px Arial,sans-serif'
  };
  function draw(t,x,align,width){ctx.textAlign=align;ctx.fillText(t,x,y,width);}
  for(const [kind,...values] of directReceiptRows(order,config)){
    ctx.font=fonts[kind]||fonts.left;
    if(kind==='rule'){
      ctx.fillRect(PAD,y+4,DIRECT_WIDTH-2*PAD,2);y+=12;
    }else if(kind==='cols'){
      values.forEach((value,i)=>draw(value,COLS[i],'right',i===0?100:COLS[i]-COLS[i-1]-8));y+=27;
    }else if(kind==='pair'||kind==='total'){
      const step=kind==='total'?38:27;
      draw(values[0],PAD,'left',278);draw(values[1],DIRECT_WIDTH-PAD,'right',245);y+=step;
    }else{
      const align=kind==='title'||kind==='center'?'center':'left';
      const step=kind==='title'?43:kind==='small'?23:28;
      for(const line of wrap(ctx,values[0],DIRECT_WIDTH-PAD*2)){
        draw(line,align==='center'?DIRECT_WIDTH/2:PAD,align,DIRECT_WIDTH-PAD*2);y+=step;
      }
    }
    if(y+8>MAX_HEIGHT)throw new Error('This bill is too long for Direct Print. Use the regular Reprint button.');
  }
  const height=y+8;
  const {data}=ctx.getImageData(0,0,DIRECT_WIDTH,height);
  const raster=new Uint8Array(DIRECT_WIDTH/8*height);
  for(let i=0;i<DIRECT_WIDTH*height;i++){
    const p=i*4;
    if((data[p]+data[p+1]+data[p+2])/3<144)raster[i>>3]|=1<<(7-(i&7));
  }
  return {width:DIRECT_WIDTH,height,raster};
}

export async function printDirectReceipt(invoice, config, code){
  if(!/^[A-Za-z0-9_-]{32}$/.test(code)) throw new Error('Enter the pairing code shown in the Windows Print Helper.');
  if(typeof globalThis.crypto?.randomUUID!=='function')throw new Error('Open the secure NM Mart admin address before using Direct Print.');
  const bitmap=directReceiptBitmap(invoice,config);
  let raw='';
  for(let i=0;i<bitmap.raster.length;i+=12000){
    raw+=String.fromCharCode(...bitmap.raster.subarray(i,i+12000));
  }
  let response;
  try{
    response=await fetch(ENDPOINT,{method:'POST',credentials:'omit',cache:'no-store',redirect:'error',
      headers:{'Content-Type':'application/json','X-NM-Print-Code':code},
      body:JSON.stringify({id:globalThis.crypto.randomUUID(),width:bitmap.width,height:bitmap.height,raster:btoa(raw)}),
      signal:AbortSignal.timeout(22000)});
  }catch{
    throw new Error('Print Helper did not confirm. Check the printer and Windows queue before trying again.');
  }
  const result=await response.json().catch(()=>null);
  if(!response.ok || !['queued','validated'].includes(result?.status)){
    throw new Error(result?.message || 'The receipt was not confirmed. Check the Windows queue before retrying.');
  }
  return result;
}

import test from 'node:test';
import assert from 'node:assert/strict';
import { DIRECT_WIDTH,directReceiptBitmap,directReceiptRows } from './directThermalReceipt.js';

const line = {product_name:'Saved test item', quantity:0.25, rate:120, pos_mrp:140, total:30, discount_amount:0};
const order = {id:'1',order_number:'NM-QA',created_at:'2026-12-23T15:00:00Z',pos_seller_gstin:'09AAAAA0000A1Z1',
 items:[line],subtotal:30,total_amount:30,cgst_amount:.72,sgst_amount:.71,tenders:{cash:30,cash_tendered:30,cash_change:0}};
const fakeCanvas=()=>({getContext:()=>({
 fillRect(){},measureText(s){return {width:s.length*10};},fillText(){},
 getImageData(x,y,w,h){const data=new Uint8ClampedArray(w*h*4).fill(255);data.fill(0,0,4);return {data};}
})});

test('receipt uses saved items, totals, quantities, vendor tax and tenders',()=>{
 const rows=directReceiptRows(order,{});
 assert.ok(rows.some(r=>r[1]==='Saved test item'));
 assert.ok(rows.some(r=>r[1]==='0.25' && r.at(-1)==='30.00'));
 assert.ok(rows.some(r=>r[1]==='NET PAYABLE' && r[2]==='₹30.00'));
 assert.ok(rows.some(r=>r[1]==='Cash tendered' && r[2]==='₹30.00'));
 assert.throws(()=>directReceiptRows({...order,items:[]},{}),/saved bill/);
});

test('row count and wrapping drive receipt height without a fixed sheet',()=>{
 const short=directReceiptBitmap(order,{},fakeCanvas);
 const long=directReceiptBitmap({...order,items:Array.from({length:26},()=>({...line,product_name:'Long product name '.repeat(8)}))},{},fakeCanvas);
 assert.equal(short.width,DIRECT_WIDTH);
 assert.equal(short.raster.length,short.height*(DIRECT_WIDTH/8));
 assert.equal(short.raster[0],128);
 assert.ok(long.height>short.height*5);
 assert.throws(()=>directReceiptBitmap({...order,items:Array(501).fill(line)},{},fakeCanvas),/too long/);
});

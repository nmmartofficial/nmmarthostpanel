import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCounterSheet,mergeCounterImport } from './counterImport.js';

const item={id:25,barcode:'0042',name:'Rice',sale_rate:100,stock:0,is_active:true};
const items=[item,{...item,id:26,barcode:'dupe'},{...item,id:27,barcode:'dupe'}];
test('imports text barcodes, reports unmatched and ambiguous, and adds duplicate rows as quantities',()=>{
 const input=[['Barcode','Qty'],['0042','0.25'],['0042','0.500'],['42',1],['dupe',2],['0042',0],[],['0042','0.002']];
 const rows=parseCounterSheet(input,items);
 assert.deepEqual(rows.map(row=>row.line),[2,3,4,5,6,8]);
 assert.equal(rows.filter(row=>row.error).length,3);
 const cart=[{...item,quantity:1}];
 assert.equal(mergeCounterImport(cart,rows,items,true)[0].quantity,1.752);
 assert.equal(cart[0].quantity,1);
 assert.throws(()=>mergeCounterImport(cart,rows,items,false),/Insufficient stock/);
 assert.throws(()=>mergeCounterImport(cart,rows,[],true),/Catalog changed/);
});

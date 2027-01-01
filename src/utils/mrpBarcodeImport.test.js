import test from 'node:test';
import assert from 'node:assert/strict';
import {parseMrpBarcodeList,resolveMrpBarcodes,appendImportedMrpItems} from './mrpBarcodeImport.js';

test('imports CSV barcode column as text, preserving zeroes and skipping duplicates',()=>{
 assert.deepEqual(parseMrpBarcodeList('\uFEFFName,Barcode,MRP\r\n"Milk, pack","0012345",999\r\nMilk,0012345,100\r\nTea,8901111111111,20'),{
   barcodes:['0012345','8901111111111'],invalid:[],duplicates:1
 });
});
test('supports pasted lines and tab-separated sheets; never silently converts scientific notation',()=>{
 assert.deepEqual(parseMrpBarcodeList('Barcode\n000007\n8.901E+12\n123.0\nBAD SPACE\nABC-2'),{
   barcodes:['000007','ABC-2'],invalid:[3,4,5],duplicates:0
 });
 assert.deepEqual(parseMrpBarcodeList('Title\tBarcode\nSoap\t0008').barcodes,['0008']);
 assert.throws(()=>parseMrpBarcodeList('111,222'),/Barcode column/);
 assert.throws(()=>parseMrpBarcodeList(Array.from({length:501},(_,i)=>String(i)).join('\n')),/500/);
});
test('batch lookup keeps only exact scoped-query matches with real MRP and reports problems',async()=>{
 const p=(id,barcode,extra={})=>({id,barcode,name:id,mrp:65,is_active:true,...extra});
 const asks=[];
 const result=await resolveMrpBarcodes(['01','02','03','04','05'],async codes=>{
   asks.push(codes);
   return [p(99,'001'),p('One','01'),p('Two','02'),p('Ambiguous','02'),p('Off','03',{is_active:false}),p('No MRP','04',{mrp:0})];
 },x=>x.is_active);
 assert.deepEqual(asks,[['01','02','03','04','05']]);
 assert.equal(result.products[0].mrp,65);
 assert.deepEqual(result.skipped.map(x=>[x.barcode,x.reason]),[
  ['02','Matches more than one product'],['03','Inactive item'],['04','Missing product name or valid MRP'],['05','Not found']
 ]);
 await assert.rejects(resolveMrpBarcodes(['01'],async()=>{throw Error('offline');}),/offline/);
});
test('import preserves current labels and overrides without doubling copies',()=>{
 const old={productId:9,mrp:80,quantity:4,queueId:21,manualOverrides:{mrp:true}};
 const rows=[{productId:9,mrp:40},{productId:10,mrp:60}];
 const first=appendImportedMrpItems([old],rows,22);
 assert.equal(first.added,1);
 assert.equal(first.alreadyQueued,1);
 assert.strictEqual(first.queue[0],old);
 assert.equal(first.queue[1].quantity,1);
 assert.equal(first.queue[1].mrp,60);
 assert.equal(appendImportedMrpItems(first.queue,rows,23).added,0);
});

test('barcode import uses the current backend item offer, not the price printed in the CSV',async()=>{
  const parsed=parseMrpBarcodeList('Barcode,MRP,Sale Price\n001234,900,800');
  const result=await resolveMrpBarcodes(parsed.barcodes,async()=>[
    {id:1,barcode:'001234',name:'Fixture product',mrp:100,sale_rate:100,discount_percent:30}
  ]);
  assert.deepEqual(result.products.map(({mrp,salePrice})=>({mrp,salePrice})),[{mrp:100,salePrice:70}]);
});

test('re-import refreshes current offer price but keeps manual label edits and quantity',()=>{
  const existing={queueId:3,productId:1,mrp:100,salePrice:100,name:'Custom',manualOverrides:{name:true},quantity:4};
  const snapshot={productId:1,mrp:100,salePrice:70,name:'From catalog'};
  const updated=appendImportedMrpItems([existing],[snapshot],4);
  assert.equal(updated.added,0);
  assert.deepEqual(updated.queue,[{...existing,salePrice:70}]);
});

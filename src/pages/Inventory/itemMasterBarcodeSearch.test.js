import test from 'node:test';
import assert from 'node:assert/strict';
import { isItemScannerBurst, matchesCounterItemSearch, waitForItemSearchEnter } from './itemMasterBarcodeSearch.js';
const code='08906073784583';
const barcodes=new Set([code,'00000000','itm-123456']);
const keys=(value,step)=>Array.from(value,(key,index)=>({key,time:index*step}));
test('typed or pasted numeric codes wait for Enter but product names stay live',()=>{
  assert.equal(waitForItemSearchEnter('08906',barcodes),true);
  assert.equal(waitForItemSearchEnter(' '+code+' ',barcodes),true);
  assert.equal(waitForItemSearchEnter('itm-123456',barcodes),true);
  assert.equal(waitForItemSearchEnter('shampoo',barcodes),false);
  assert.equal(waitForItemSearchEnter('',barcodes),false);
});
test('only a complete known fast barcode burst can submit without a suffix',()=>{
  assert.equal(isItemScannerBurst(code,keys(code,13),barcodes),true);
  assert.equal(isItemScannerBurst(code,keys(code,66),barcodes),false);
  assert.equal(isItemScannerBurst(code,[],barcodes),false);
  assert.equal(isItemScannerBurst(code.slice(0,-1),keys(code.slice(0,-1),10),barcodes),false);
  assert.equal(isItemScannerBurst('08906073784584',keys('08906073784584',10),barcodes),false);
  assert.equal(isItemScannerBurst(code,[...keys(code,10).slice(0,-1),{key:'2',time:130}],barcodes),false);
});
test('exact known barcode wins over HSN or partial match and preserves leading zeros',()=>{
  const exact={barcode:code,name:'Test shampoo',hsn_code:'3305'};
  const other={barcode:'089060737845830',name:'Another shampoo',hsn_code:code};
  assert.equal(matchesCounterItemSearch(exact,code,true),true);
  assert.equal(matchesCounterItemSearch(other,code,true),false);
  assert.equal(matchesCounterItemSearch(exact,code.slice(1),false),false);
  assert.equal(matchesCounterItemSearch(exact,'3305',false),true);
  assert.equal(matchesCounterItemSearch(exact,'sham',false),true);
});

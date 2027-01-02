import test from 'node:test';
import assert from 'node:assert/strict';
import { ITEM_MASTER_IMPORT_MODES,validateItemBarcodeImport } from './itemMasterImportModes.js';
test('all visible reference modes are listed without treating unconnected modes as imports',()=>{
  assert.deepEqual(ITEM_MASTER_IMPORT_MODES.map(row=>row[0]),[
    'App Without Op','App','Update Brand','Import Opening','Import By Name','Import By Barcode','Update BSP'
  ]);
  assert.deepEqual(ITEM_MASTER_IMPORT_MODES.filter(row=>!row[1]).map(row=>row[0]),['Import By Barcode']);
});
test('barcode preview blocks duplicate, missing and rounded text representations',()=>{
  const a={barcode:'0001234567890',itname:'Item A'};
  assert.equal(validateItemBarcodeImport([a,{barcode:'0001234567891',name:'Item B'}]),2);
  assert.throws(()=>validateItemBarcodeImport([]),/No item rows/);
  assert.throws(()=>validateItemBarcodeImport([a,a]),/duplicate barcode/);
  assert.throws(()=>validateItemBarcodeImport([{...a,barcode:'1.23456E+11'}]),/scientific notation/);
  assert.throws(()=>validateItemBarcodeImport([{...a,barcode:''}]),/barcode/);
  assert.throws(()=>validateItemBarcodeImport([{...a,itname:''}]),/item name/);
});

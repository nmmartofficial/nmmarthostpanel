import test from 'node:test';
import assert from 'node:assert/strict';
import { ITEM_MASTER_IMPORT_MODES,validateItemBarcodeImport,prepareItemMetadataImport,applyItemMetadataImport } from './itemMasterImportModes.js';
test('all visible reference modes are listed without treating unconnected modes as imports',()=>{
  assert.deepEqual(ITEM_MASTER_IMPORT_MODES.map(row=>row[0]),[
    'App Without Op','App','Update Brand','Import Opening','Import By Name','Import By Barcode','Update BSP'
  ]);
  assert.deepEqual(ITEM_MASTER_IMPORT_MODES.filter(row=>!row[1]).map(row=>row[0]),['Update Brand','Import By Name','Import By Barcode']);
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

const products=[
  {id:'11',name:'Tea',itname:'Tea',barcode:'000111',stock:15,brand_id:4,brand_name:'Old',brandcode:'Old'},
  {id:'12',name:'Snack',barcode:'000222'},
  {id:'13',name:'Other',barcode:'000333',is_active:false}
];
const brands=[{id:4,name:'Old'},{id:5,name:'Next'},{id:6,name:'Disabled',is_active:false}];

test('brand mode updates only brand fields; stock and prices in the file are ignored',()=>{
  assert.deepEqual(prepareItemMetadataImport('Update Brand',[
    {barcode:'000111',brand_name:'Next',stock:0,sale_rate:1}
  ],products,brands),[{id:'11',rowNumber:2,patch:{brand_id:5,brand_name:'Next',brandcode:'Next'}}]);
  assert.deepEqual(prepareItemMetadataImport('Update Brand',[{barcode:'000111',brand_id:4}],products,brands),[]);
  assert.throws(()=>prepareItemMetadataImport('Update Brand',[{barcode:'000111',brand_id:6}],products,brands),/active brand/);
  assert.throws(()=>prepareItemMetadataImport('Update Brand',[{barcode:'000333',brand_id:5}],products,brands),/No matching active/);
});

test('name mode never selects fuzzy, duplicated or inconsistent matches or changes finance fields',()=>{
  const plan=prepareItemMetadataImport('Import By Name',[{name:' tea ',print_name:'Tea pack'}],products,brands);
  assert.deepEqual(plan,[{id:'11',rowNumber:2,patch:{print_name:'Tea pack',itnameprint:'Tea pack'}}]);
  assert.throws(()=>prepareItemMetadataImport('Import By Name',[{name:'Te',print_name:'Tea'}],products,brands),/No matching/);
  assert.throws(()=>prepareItemMetadataImport('Import By Name',[{name:'Tea',barcode:'000222',print_name:'Tea'}],products,brands),/does not match/);
  assert.throws(()=>prepareItemMetadataImport('Import By Name',[{name:'Tea',mrp:20}],products,brands),/Do not include rates/);
  assert.throws(()=>prepareItemMetadataImport('Import By Name',[{name:'Tea',print_name:'Tea'}],[...products,{id:20,name:'tea'}],brands),/Multiple items/);
});

test('apply stops on unconfirmed write and reports how many rows were confirmed',async()=>{
  const writes=[];
  const plan=[{id:'11',rowNumber:2,patch:{brand_id:5}},{id:'12',rowNumber:3,patch:{brand_id:5}},{id:'13',rowNumber:4,patch:{brand_id:5}}];
  await assert.rejects(()=>applyItemMetadataImport(plan,async (id,patch)=>{
    writes.push(id);
    return id==='11'?{id,...patch}:null;
  }),/1 row\(s\) confirmed.*row 3/);
  assert.deepEqual(writes,['11','12']);
});

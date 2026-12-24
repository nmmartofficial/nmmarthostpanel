import assert from 'node:assert/strict';
import test from 'node:test';
import {itemMasterStoredValues,itemMasterBrand,itemMasterCategory,itemMasterSubcategory,itemMasterPurchaseValue} from './itemMasterDisplay.js';

test('real Item Master shape prefers stored GST and private canonical purchase rate over legacy zero',()=>{
  const item={name:'Lite Horlicks',gst_percent:'18.00',gst:'0.00',stock:'-1.000',purchase_rate:'267.05',purcrate:'0.00',discount_percent:'5',discperc:'0'};
  assert.deepEqual(itemMasterStoredValues(item,true),{name:'Lite Horlicks',hsn:null,stock:-1,gst:18,purchaseRate:267.05,discount:5});
  assert.equal(itemMasterStoredValues(item,false).purchaseRate,null);
  assert.equal(itemMasterPurchaseValue(item,false),null);
  assert.equal(itemMasterPurchaseValue(item,true),-267.05);
});
test('recorded zero is not missing and never falls through to a stale alias',()=>{
  const item={gst_percent:0,gst:18,stock:0,opstock:9,purchase_rate:0,purcrate:13};
  assert.equal(itemMasterStoredValues(item,true).gst,0);
  assert.equal(itemMasterStoredValues(item,true).stock,0);
  assert.equal(itemMasterStoredValues(item,true).purchaseRate,0);
  assert.equal(itemMasterStoredValues({stock:' ',opstock:5},true).stock,null);
  assert.equal(itemMasterStoredValues({gst:'5',purcrate:'20'},true).purchaseRate,20);
  assert.equal(itemMasterStoredValues({gst:' '}).gst,null);
});
test('label lookup uses exact stored ID or actual text, never guesses absent brands',()=>{
  assert.equal(itemMasterBrand({brand_id:20,brand_code:'10'},[{id:10,name:'Other'},{id:20,name:'Nestle'}]),'Nestle');
  assert.equal(itemMasterBrand({brand_name:' ',brand:'Pepsodent'}),'Pepsodent');
  assert.equal(itemMasterBrand({brand_code:'20'}),'—');
  assert.equal(itemMasterCategory({category_id:'31',category_name:'Old'},[{id:31,name:'Grocery'}]),'Grocery');
  assert.equal(itemMasterSubcategory({subcategory_name:' ',sub_category_name:'Baby Food'}),'Baby Food');
});

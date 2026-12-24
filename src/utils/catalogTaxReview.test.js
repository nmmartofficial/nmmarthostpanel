import assert from 'node:assert/strict';
import test from 'node:test';
import { catalogTaxReview, needsPosCessReview } from './catalogTaxReview.js';

const store = { tenant_id: 1, company_code: 'NMM001' };
const item = { ...store, id: 7, is_active: true, is_deleted: false, name: 'Soda', barcode: '00112',
  hsn_code: '2202', gst_percent: '28', cess_percent: '12', cess: 0 };
test('CESS queue reports stored values, preserves the barcode and strictly filters current active records', () => {
  const result = catalogTaxReview([item, {...item, id: 8, company_code:'OTHER'}, {...item, id: 9, tenant_id:2},
    {...item,id:10,is_deleted:true}, {...item,id:11,is_active:false}, {...item,id:12,tenant_id:null}], store);
  assert.equal(result.length, 1);
  assert.equal(result[0].barcode,'00112');
  assert.equal(result[0].gst,28);
  assert.equal(result[0].cess,12);
  assert.match(result[0].reasons[0],/verify supplier/);
  assert.deepEqual(catalogTaxReview([item], null), []);
});
test('legacy values appear without inventing a missing tax rate', () => {
  const [row] = catalogTaxReview([{ ...item, hsn_code: '', hsncode: '', gst_percent: null, cess_percent:null, cess: 2 }],store);
  assert.equal(row.gst,null);
  assert.equal(row.legacyCess,2);
  assert.ok(row.reasons.includes('HSN missing'));
  assert.deepEqual(catalogTaxReview([{ ...item, cess_percent: '0', hsncode: '2202' }],store),[]);
  assert.equal(needsPosCessReview({cess_percent:0,cess:5}),true);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import {batchCoverage,batchPurchaseQuery,batchCountSheetColumns,batchCountSheetRow} from './purchaseBatchCoverage.js';
import {adminReportCsv} from './adminReportCsv.js';

test('counts only actual batch and expiry documentation, not current stock',()=>{
  assert.deepEqual(batchCoverage([
    {batch_number:'B1',expiry_date:'2026-12-30'}, {batch_number:' ',expiry_date:'2026-12-30'},
    {batch_number:'B2',expiry_date:null}, {batch_number:null,expiry_date:'2026-02-30'},
  ]),{total:4,documented:1,missingBatch:2,missingExpiry:2});
});

test('received-date review includes missing records and bounds IST date, tenant, company and cursor',()=>{
  const calls=[];
  const chain=new Proxy({}, {get:(_,key)=>(...args)=>{calls.push([key,...args]);return chain;}});
  batchPurchaseQuery(chain,{tenant:1,company:'NMM001',range:'received90',today:'2026-12-24',after:9,limit:51});
  assert.deepEqual(calls.filter(([k])=>k!=='select'),[['from','purchase_items'],['eq','tenant_id',1],
    ['eq','company_code','NMM001'],['gte','created_at','2026-09-26T00:00:00+05:30'],
    ['lt','created_at','2026-12-25T00:00:00+05:30'],['gt','id',9],['order','id',{ascending:true}],['limit',51]]);
});

test('expired view excludes today; upcoming includes both endpoints',()=>{
  for(const range of ['expired','7']) {
    const calls=[];
    const chain=new Proxy({}, {get:(_,key)=>(...args)=>{calls.push([key,...args]);return chain;}});
    batchPurchaseQuery(chain,{tenant:1,company:'NMM001',range,today:'2026-12-24',limit:51});
    assert.deepEqual(calls.filter(call=>call[1]==='expiry_date'),range==='expired'?
      [['not','expiry_date','is',null],['lte','expiry_date','2026-12-23']]:
      [['not','expiry_date','is',null],['lte','expiry_date','2026-12-31'],['gte','expiry_date','2026-12-24']]);
  }
});

test('exports receipt reference and quantity separately from blank observations, with CSV sanitization',()=>{
  const row=batchCountSheetRow({id:3,purchase_id:7, product_name_snapshot:'=FORMULA()',quantity:'1.250'});
  assert.equal(row.length,batchCountSheetColumns.length);
  assert.deepEqual(row.slice(6),['1.250','','','','','']);
  assert.match(adminReportCsv(batchCountSheetColumns,[row]),/"'=FORMULA\(\)"/);
});

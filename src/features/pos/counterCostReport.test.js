import test from 'node:test';
import assert from 'node:assert/strict';
import {summarizeCosts,loadCostReport,canViewCosts} from './counterCostReport.js';

test('verified historical costs produce gross margin excluding tax',()=>{
  const [r]=summarizeCosts([{product_id:1,quantity:2,total:236,gst_amount:36,cess_amount:0,
    recorded_purchase_rate:60,cost_basis_verified:true}]);
  assert.equal(r.cost,12000);assert.equal(r.profit,8000);assert.equal(r.margin,40);
});
test('missing or unverified historical costs never become zero profit',()=>{
  const [r]=summarizeCosts([{product_id:1,quantity:1,total:118,gst_amount:18,cess_amount:0,
    recorded_purchase_rate:60,cost_basis_verified:false}]);
  assert.equal(r.profit,null);assert.equal(r.unverified,1);
});
test('cost access is restricted and report errors fail closed',async()=>{
  assert.equal(canViewCosts({role:'manager',tenant_id:1,company_code:'NM'}),false);
  await assert.rejects(loadCostReport({rpc:async()=>({error:true})},
    {role:'admin',tenant_id:1,company_code:'NM'},'2026-12-01','2026-12-31'),/unavailable/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { fillProductCosts, withoutProductCosts } from './productCostPrivacy.js';
const rows=[{id:1,purchase_rate:17,purcrate:20,cost_price:21,sale_rate:100},{id:2,sale_rate:12}];
test('cashier and caches do not keep the three cost fields',async()=>{
  const blank=[{id:1,sale_rate:100},{id:2,sale_rate:12}];
  assert.deepEqual(rows.map(withoutProductCosts),blank);
  assert.deepEqual(await fillProductCosts({rpc:()=>{throw Error('unexpected RPC');}},rows,{user:{role:'cashier'}}),blank);
});
test('admin applies only server-returned rows and rejects an out-of-scope response',async()=>{
  const scope={user:{role:'admin'},tenantId:1,companyCode:'NMM001'};
  const db={rpc:async(name,args)=>{
    assert.equal(name,'nm_admin_product_costs');
    assert.deepEqual(args,{p_tenant:1,p_company:'NMM001',p_ids:['1','2']});
    return {data:[{id:'1',purchase_rate:44,purcrate:43,cost_price:null}]};
  }};
  assert.deepEqual(await fillProductCosts(db,rows,scope),[{id:1,sale_rate:100,purchase_rate:44,purcrate:43,cost_price:null},{id:2,sale_rate:12}]);
  await assert.rejects(fillProductCosts({rpc:async()=>({data:[{id:'400'}]})},rows,scope),/Unexpected/);
});

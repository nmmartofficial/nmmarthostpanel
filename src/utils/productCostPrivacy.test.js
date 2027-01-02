import test from 'node:test';
import assert from 'node:assert/strict';
import { fillProductCosts, refreshChangedProductCosts, withoutProductCosts } from './productCostPrivacy.js';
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

test('unchanged catalog keeps hydrated references without making a cost request', async () => {
  const previous = [{ id: 1, name: 'first', purchase_rate: 8 }, { id: 2, stock: 5, cost_price: 19 }];
  const rows = previous.map(withoutProductCosts);
  assert.equal(await refreshChangedProductCosts(rows, previous, () => {
    throw Error('No backend cost request for unchanged products');
  }), previous);
});

test('only new or changed rows are hydrated; removals stay removed', async () => {
  const first = { id: 1, name: 'first', purchase_rate: 8 };
  const previous = [first, { id: 2, stock: 5, cost_price: 19 }, { id: 4, stock: 2 }];
  const rows = [withoutProductCosts(first), { id: 2, stock: 4 }, { id: 3, stock: 8 }];
  const hydrated = await refreshChangedProductCosts(rows, previous, incoming => {
    assert.deepEqual(incoming, rows.slice(1));
    return incoming.map(row => ({ ...row, cost_price: 20 }));
  });
  assert.equal(hydrated[0], first);
  assert.deepEqual(hydrated.slice(1), [{ id: 2, stock: 4, cost_price: 20 }, { id: 3, stock: 8, cost_price: 20 }]);
});

test('a changed backend timestamp refreshes protected costs even when other public fields match', async () => {
  const previous = [{ id: 1, updated_at: '2027-01-01T00:00:00Z', purchase_rate: 4 }];
  const rows = [{ id: 1, updated_at: '2027-01-02T00:00:00Z' }];
  const result = await refreshChangedProductCosts(rows, previous, incoming =>
    incoming.map(row => ({ ...row, purchase_rate: 9 })));
  assert.equal(result[0].purchase_rate, 9);
  await assert.rejects(refreshChangedProductCosts(rows, previous, () => [{ id: 2 }]), /Invalid/);
});

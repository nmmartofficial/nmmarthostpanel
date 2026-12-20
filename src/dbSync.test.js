import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';

// Replace every network and auth dependency before loading the real adapter.
const bundle = await build({
  entryPoints:['src/dbSync.js'],bundle:true,write:false,platform:'node',format:'esm',
  define:{'import.meta.env.DEV':'false'},
  plugins:[{name:'offline',setup(api){
    api.onResolve({filter:/^\.\/(supabase|utils\/security)$/},args=>({path:args.path,namespace:'mock'}));
    api.onLoad({filter:/.*/,namespace:'mock'},()=>({contents:
      'export const supabase={from:(t)=>globalThis.fakeStore.from(t)},supabaseConfig={},secureStorage={getItem:()=>globalThis.fakeStore.scope};'
    }));
  }}]
});
const {dbSync}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'));

function setup(result={data:[],error:null}) {
  const calls=[];
  globalThis.fakeStore={scope:{tenant_id:5,company_code:'STORE'},from(t){
    calls.push(['from',t]);
    const q=new Proxy({}, {get(_,key){
      if(key==='then')return resolve=>resolve(typeof result === 'function' ? result(calls) : result);
      return (...args)=>{calls.push([key,...args]);return q};
    }});
    return q;
  }};
  return calls;
}
test('empty catalog stays scoped, with no mutations or fallback to another company',async()=>{
  const calls=setup();
  assert.deepEqual(await dbSync.fetch('products',{throwOnError:true}),[]);
  assert.deepEqual(calls.filter(c=>c[0]==='eq'),[['eq','company_code','STORE'],['eq','tenant_id',5]]);
  assert.equal(calls.filter(c=>c[0]==='from').length,1);
  assert.ok(!calls.some(c=>['insert','update','upsert','delete'].includes(c[0])));
});
test('partial product changes do not rename or reactivate, and no-row writes fail once',async()=>{
  const calls=setup();
  await assert.rejects(dbSync.update('products',123,{stock:7}),/matched no row/);
  const updates=calls.filter(c=>c[0]==='update');
  assert.equal(updates.length,1);
  assert.deepEqual(Object.keys(updates[0][1]).sort(),['stock','updated_at']);
});
test('missing store cannot select orders from a default store',async()=>{
  const calls=setup();
  globalThis.fakeStore.scope=null;
  await assert.rejects(dbSync.fetch('orders',{throwOnError:true}),/Select a store/);
  assert.equal(calls.length,0);
});
test('log queries use company_code only',async()=>{
  const calls=setup();
  await dbSync.fetch('system_logs',{throwOnError:true});
  assert.deepEqual(calls.filter(c=>c[0]==='eq'),[['eq','company_code','STORE']]);
});
test('settings use the composite key and do not retry denied upserts as inserts',async()=>{
  const calls=setup({data:null,error:new Error('denied')});
  await assert.rejects(dbSync.insert('app_config',{key:'label',value:'demo'}),/denied/);
  assert.equal(calls.find(c=>c[0]==='upsert')[2].onConflict,'tenant_id,key');
  assert.equal(calls.filter(c=>c[0]==='insert').length,0);
});

test('bulk status changes use scoped updates without inserting incomplete rows',async()=>{
  const calls=setup({data:[{id:1}],error:null});
  await dbSync.saveBatch('categories',[{id:1,is_active:false},{id:2,is_active:true}]);
  assert.equal(calls.filter(c=>c[0]==='update').length,2);
  assert.deepEqual(calls.filter(c=>c[0]==='eq'&&c[1]==='id').map(c=>c[2]),[1,2]);
});
test('order and payment deletion stops before any network request',async()=>{
  const calls=setup();
  for(const table of ['orders','order_items','payment_transactions']){
    await assert.rejects(dbSync.delete(table,123),/archive/);
    assert.equal((await dbSync.deleteAll(table)).success,false);
  }
  assert.equal(calls.length,0);
});

test('capped pages preserve every tied row and respect explicit limits', async () => {
  const rows = Array.from({length:2501}, (_,id) => ({id, created_at:'2026-01-01'}));
  const calls = setup(history => {
    const [,start,end] = history.at(-1);
    return {data:rows.slice(start, Math.min(start + 400, end + 1))};
  });
  const options = {throwOnError:true};
  assert.deepEqual(await dbSync.fetch('purchases',options), rows);
  assert.deepEqual(calls.filter(([key]) => key === 'order').slice(0,2).map(c=>c[1]), ['created_at','id']);
  assert.deepEqual(await dbSync.fetch('purchases',{...options,limit:450}),rows.slice(0,450));
  assert.deepEqual(await dbSync.fetchProducts(), rows);
  assert.deepEqual(await dbSync.fetchProductsUpdatedSince('2025-01-01'), rows);
});

// No network client. Both clusters are disposable in-memory PostgreSQL instances.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {buildAtomicCheckoutPayload} from '../src/utils/pos/atomicCheckout.js';

const sql = name => readFileSync(new URL(name,import.meta.url),'utf8');
const user = id => '00000000-0000-0000-0000-00000000000'+id;
const login = async (db,id) => {
  await db.exec('reset role; set role authenticated');
  await db.query("select set_config('fixture.user_id',$1,false)",[user(id)]);
};
async function isolation(db) {
  for (const id of [1,4,2,5,3,6,1]) {
    await login(db,id);
    const code = id <= 3 ? 'A' : 'B';
    assert.deepEqual((await db.query('select company_code from products')).rows,[{company_code:code}]);
    assert.deepEqual((await db.query('select company_code from orders')).rows,[{company_code:code}]);
    assert.deepEqual((await db.query('select auth_user_id from admin_users')).rows,[{auth_user_id:user(id)}]);
  }
  await db.exec('reset role');
}
function sale(t) {
  return buildAtomicCheckoutPayload({cart:[{id:t,sale_rate:150,quantity:1,gst_percent:5}],
    totalAmount:150,subtotal:150,paidAmount:170,paymentMethod:'mixed',paymentAmounts:{Cash:120,UPI:50},paymentReferences:{upi:'fixture-upi-'+t},
    transactionId:'fixture_sale_0'+t,tenantId:t,companyCode:t===1?'A':'B',cashierAdminUserId:t===1?1:4});
}
const run = async (db,payload) => (await db.query('select public.place_order_once($1::jsonb) as id',[JSON.stringify(payload)])).rows[0].id;
async function snapshot(db) {
  const result={};
  for (const table of ['pos_cashier_shifts','orders','payments','products','movements','wallet','admin_users','companies','nm_settlement.receipts','nm_settlement.adjustments']) {
    result[table]=(await db.query('select * from '+table+' order by 1,2')).rows;
  }
  return result;
}
const db = new PGlite();
await db.exec(sql('store-fixture.sql'));
await db.exec(`create table pos_cashier_shifts(id bigint primary key,admin_user_id bigint,tenant_id bigint,company_code text,status text);
insert into pos_cashier_shifts values(1,1,1,'A','open'),(2,4,2,'B','open');`);
await db.exec(sql('checkout-staging.sql'));
await db.exec(sql('checkout-staging.sql'));
await db.exec(sql('wallet-staging.sql'));
const debit = (amount,key) => db.query("select public.adjust_wallet_once(7,1,'A',$1,'debit','sample',$2)",[amount,key]);
await login(db,1);
await assert.rejects(debit(150,user(7)),/administrator required/);
await login(db,6);
await assert.rejects(debit(150,user(7)),/administrator required/);
await login(db,3);
await debit(150,user(7));
await debit(150,user(7));
await assert.rejects(debit(100,user(7)),/Request mismatch/);
await assert.rejects(debit(100,user(8)),/not confirmed/);
await db.exec('reset role');
for (const t of [1,2]) {
  await login(db,t===1?1:4);
  const p=sale(t);
  const oid=await run(db,p);
  assert.equal(await run(db,p),oid);
  await assert.rejects(run(db,{...p,coupon_code:'change'}),/Request mismatch/);
  await assert.rejects(run(db,sale(t===1?2:1)),/Store and cashier/);
  await assert.rejects(run(db,{...p,transaction_id:'invalid_stock',items:[{product_id:999}]}),/Stock rejected/);
  await assert.rejects(run(db,{...p,payment:{...p.payment,tenders:{cash:120,upi:50,card:0}}}),/Invalid settlement/);
}
await isolation(db);
const before=await snapshot(db);
assert.deepEqual(before.wallet.map(w=>+w.balance),[50,350]);
assert.equal(before['nm_settlement.adjustments'].length,1);
assert.equal(before.orders.length,2);
assert.deepEqual(before.products.map(p=>p.stock),[9,7]);
assert.deepEqual(before.payments.map(p=>+p.amount),[150,150]);
assert.deepEqual(before.movements.map(p=>p.units),[-1,-1]);
assert.deepEqual(before['nm_settlement.receipts'].map(r=>[+r.cash,+r.upi,+r.card]),[[100,50,0],[100,50,0]]);
const backup=await db.dumpDataDir('gzip');
if (process.argv[2]) writeFileSync(process.argv[2],new Uint8Array(await backup.arrayBuffer()),{flag:'wx'});
await db.close();
const start=Date.now();
const restored=new PGlite({loadDataDir:backup});
assert.deepEqual(await snapshot(restored),before);
await isolation(restored);
await login(restored,1);
assert.equal(await run(restored,sale(1)),before.orders[0].id);
await restored.exec('reset role');
assert.deepEqual(await snapshot(restored),before);
console.log('PASS: two stores, six profiles, split tender, replay, rollback and ten restored tables.',backup.size,'bytes, restore + verification',Date.now()-start,'ms');
await restored.close();

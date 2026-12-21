// Build a BIGINT-compatible candidate only inside an empty PGlite fixture.
// Do not replay historical SQL against a deployed project.
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const read = file => readFileSync(new URL(file,import.meta.url),'utf8');
const db = new PGlite();
await db.exec(read('store-fixture.sql'));
await db.exec(`
  create table auth.users(id uuid primary key);
  insert into auth.users select auth_user_id from public.admin_users;
  alter table orders add column status text default 'delivered', add column order_status text,
    add column created_at timestamptz default now();
  create table order_items(id bigint primary key,order_id bigint, product_id bigint,
    quantity numeric,qty numeric,product_name text,is_returned boolean,total numeric,rate numeric,
    price numeric,discount_amount numeric,gst_amount numeric,gst_percent numeric);
  create table inventory_logs(product_id bigint,change_qty numeric);
`);
const archive=read('../supabase/legacy-sql/20261020__pos_step7_returns_refunds_shifts.sql');
await db.exec(archive);
await db.exec(read('tenant-staging.sql'));
await db.exec(read('checkout-staging.sql'));
await db.exec(read('shift-staging.sql'));
const one = async (sql,args=[]) => (await db.query(sql,args)).rows[0].v;
const key = () => crypto.randomUUID();
const login=async id=>{
  await db.exec('reset role; set role authenticated');
  await db.query("select set_config('fixture.user_id',$1,false)",['00000000-0000-0000-0000-00000000000'+id]);
};
await login(3);
const shift=await one("select pos_cashier_shift_open(1,'A',100,$1) v",[key()]);
await db.exec('reset role');
await db.query("insert into orders(tenant_id,company_code,total_amount,payment_status,cashier_shift_id) values(1,'A',150,'paid',$1)",[shift.id]);
await db.exec("insert into order_items(id,order_id,product_id,quantity,product_name,total,rate) values(1,1,1,2,'Coffee',150,75)");
const request=key();
const refund=(qty,id)=>one("select process_pos_return(1,'A',1,$1::jsonb,'Sample return',$2) v",[
  JSON.stringify([{order_item_id:1,quantity:qty,restockable:true}]),id]);
await login(6);
await assert.rejects(refund(1,request),/AUTHORIZATION_REQUIRED/);
await login(3);
const result=await refund(1,request);
assert.equal(Number(result.refund_amount),75);
assert.equal(result.refund_status,'pending');
assert.equal((await refund(1,request)).return_id,result.return_id);
await assert.rejects(refund(2,key()),/EXCEEDS_REMAINING/);
const mixed = {transaction_id:'mixed_test_sale',order_header:{tenant_id:1,company_code:'A',
  cashier_admin_user_id:3,order_type:'pos_counter',total_amount:150,payment_method:'mixed'},
  payment:{amount:150,received:150,change:0,method:'mixed',tenders:{cash:100,upi:50,card:0}},
  items:[{product_id:1}]};
await one('select place_order_once($1::jsonb) v',[JSON.stringify(mixed)]);
const closed=await one("select pos_cashier_shift_close($1,350,$2,'A',1) v",[shift.id,key()]);
assert.equal(Number(closed.variance),0);
await db.exec('reset role');
assert.equal(await one('select stock v from products where id=1'),10);
assert.equal(Number(await one('select count(*) v from pos_refund_requests')),1);
assert.equal(Number(await one('select count(*) v from inventory_logs')),1);
await assert.rejects(db.exec(read('tenant-staging.sql')), /Shift history requires/);
await db.exec('rollback');
assert.equal(Number(await one('select count(*) v from pos_cashier_shifts')),1);
console.log('PASS: BIGINT staging candidate, separate stores, partial return, one pending refund and restock, mixed shift closed with zero variance.');
await db.close();

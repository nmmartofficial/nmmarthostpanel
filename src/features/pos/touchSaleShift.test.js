import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

const read = file => readFile(new URL('../../../'+file,import.meta.url),'utf8');

test('numeric cashier shifts preserve tenant boundaries, stable retries and reconciliation',async()=>{
 const db=new PGlite();
 try{
  await db.exec(await read('qa/store-fixture.sql'));
  await db.exec(
    'create table auth.users(id uuid primary key); insert into auth.users select auth_user_id from public.admin_users;'+
    "alter table orders add column status text default 'delivered', add column order_status text, add column created_at timestamptz default now();"+
    'create table order_items(id bigint primary key,order_id bigint,product_id bigint,quantity numeric,qty numeric,product_name text,is_returned boolean,total numeric,rate numeric,price numeric,discount_amount numeric,gst_amount numeric,gst_percent numeric);'+
    'create table inventory_logs(product_id bigint,change_qty numeric);');
  await db.exec(await read('supabase/legacy-sql/20261020__pos_step7_returns_refunds_shifts.sql'));
  const migration=await read('qa/touch-sale-shift-scope.sql');
  await db.exec(migration);
  const one=async(sql,args=[])=> (await db.query(sql,args)).rows[0].v;
  const as=async(id)=>{
    await db.exec('reset role; set role authenticated');
    await db.query("select set_config('fixture.user_id',$1,false)",['00000000-0000-0000-0000-00000000000'+id]);
  };
  await as(3);
  assert.equal(await one("select pos_cashier_shift_current(1,'A') v"),null);
  await assert.rejects(one("select pos_cashier_shift_current(2,'B') v"),/AUTHORIZATION_REQUIRED/);
  const open="select pos_cashier_shift_open(1,'A',$1,$2) v";
  const request=crypto.randomUUID();
  const shift=await one(open,[100,request]);
  assert.ok(shift.id>0);
  assert.equal((await one(open,[100,request])).replayed,true);
  await assert.rejects(one(open,[101,request]),/IDEMPOTENCY_KEY_CONFLICT/);
  assert.equal((await one("select pos_cashier_shift_current(1,'A') v")).id,shift.id);
  await db.exec('reset role');
  assert.equal(await one("select pg_typeof(tenant_id)::text v from pos_cashier_shifts"),'bigint');
  const unchanged = await one("select to_regprocedure('public.pos_order_returnable_items(bigint,text,uuid)')::text v");
  assert.ok(unchanged);
  await db.query("insert into orders(tenant_id,company_code,total_amount,payment_status,cashier_shift_id) values(1,'A',20,'paid',$1),(2,'B',1000,'paid',$1)",[shift.id]);
  await as(3);
  const movement="select pos_cashier_shift_record_movement($1,$2,$3,'Cash drawer',$4,'A',1) v";
  const cashIn=crypto.randomUUID();
  await one(movement,[shift.id,'cash_in',5,cashIn]);
  assert.equal((await one(movement,[shift.id,'cash_in',5,cashIn])).replayed,true);
  await one(movement,[shift.id,'cash_out',2,crypto.randomUUID()]);
  await as(6);
  await assert.rejects(one("select pos_cashier_shift_close($1,123,$2,'B',2) v",[shift.id,crypto.randomUUID()]),/NOT_FOUND_IN_STORE/);
  await as(3);
  const close="select pos_cashier_shift_close($1,123,$2,'A',1) v";
  const closeKey=crypto.randomUUID();
  const result=await one(close,[shift.id,closeKey]);
  assert.equal(result.expected_cash,123);
  assert.equal(result.variance,0);
  assert.equal((await one(close,[shift.id,closeKey])).replayed,true);
  assert.equal(await one("select pos_cashier_shift_current(1,'A') v"),null);
  await db.exec('reset role');
  await assert.rejects(db.exec(migration),/Shift history requires/);
  await db.exec('rollback');
  assert.equal(await one('select count(*)::int v from pos_cashier_shifts'),1);
  assert.equal(await one('select count(*)::int v from pos_cashier_shift_movements'),2);
 }finally{await db.close();}
});

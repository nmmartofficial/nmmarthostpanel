import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {canCancelShortage,itemShortageArgs,mergeShortageResult} from '../../src/pages/Orders/orderItemShortage.js';

const uid='11111111-1111-1111-1111-111111111111';
const other='22222222-2222-2222-2222-222222222222';
const fixture=[
 {product_id:2,quantity:2,unit_price:20,line_total:40,mrp:22,discount_amount:4,gst_percent:5,cgst_amount:.95,sgst_amount:.95,taxable_amount:38.10,cess_amount:0},
 {product_id:3,quantity:1,unit_price:100,line_total:100,mrp:100,discount_amount:0,gst_percent:0,cgst_amount:0,sgst_amount:0,taxable_amount:100,cess_amount:0}
];
const revision='2026-01-01T00:00:00.000Z';
test('server: isolated preview, partial/full line, no restock, authorization, stale retry and rejection',async()=>{
 const db=new PGlite();
 try {
  await db.exec("create role anon; create role authenticated; create schema auth; grant usage on schema auth to authenticated; create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$");
  await db.exec("create table public.companies(id bigint,company_code text,is_active boolean,status text); create table public.admin_users(auth_user_id uuid,tenant_id bigint,company_code text,is_active boolean,status text,role text); create table public.order_items(order_id bigint); create table public.products(id bigint,stock numeric); insert into public.products values(2,0),(3,5)");
  const nums=['wallet_applied','offer_discount','coupon_discount','points_discount','manual_discount_value','packaging_charge','round_off','igst_amount','subtotal','discount','cgst_amount','sgst_amount','cess_amount','total_gst','total','total_amount','amount_due','delivery_charge'];
  await db.exec("create table public.orders(id bigint primary key,tenant_id bigint,company_code text,customer_id uuid,idempotency_payload_hash text,cashier_shift_id bigint,admin_archived_at timestamptz,is_deleted boolean,invoice_generated boolean,invoice_printed_at timestamptz,order_status varchar,status text,payment_method varchar,payment_mode text,payment_status varchar,razorpay_order_id text,razorpay_payment_id text,items jsonb,updated_at timestamptz,"+nums.map(n=>n+" numeric").join(",")+")");
  await db.exec("insert into public.companies values(1,'NMM001',true,'active'),(2,'OTHER',true,'active')");
  await db.query("insert into public.admin_users values($1,1,'NMM001',true,'active','admin'),($2,2,'OTHER',true,'active','admin')",[uid,other]);
  await db.query("insert into public.orders(id,tenant_id,company_code,customer_id,idempotency_payload_hash,items,updated_at,order_status,status,payment_method,payment_mode,payment_status,subtotal,discount,cgst_amount,sgst_amount,total_gst,total,total_amount,amount_due,delivery_charge) values(1,1,'NMM001',$1,'snapshot',$2,$3,'pending','pending','cod','cod','pending',140,4,.95,.95,1.90,160,160,160,20)",[other,JSON.stringify(fixture),revision]);
  await db.exec(readFileSync(new URL('./install.sql',import.meta.url),'utf8'));
  const user=async id=>{await db.exec('reset role');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);await db.exec('set role authenticated');};
  const call=async (prod,q,at,apply)=>(await db.query('select public.admin_cancel_order_item(1,$1,$2,$3,$4) as r',[prod,q,at,apply])).rows[0].r;
  await db.exec('set role anon');
  await assert.rejects(call(2,1,revision,true),/permission denied/);
  await user(other);await assert.rejects(call(2,1,revision,true),/active admin store/);
  await user(uid);
  await assert.rejects(call(2,3,revision,false),/unambiguous/);
  const quote=await call(2,1,revision,false);
  assert.equal(quote.amount_due,140);assert.equal(quote.total_gst,.95);assert.equal(quote.applied,false);
  await db.exec('reset role');
  assert.equal(Number((await db.query('select total from public.orders')).rows[0].total),160);
  assert.equal(Number((await db.query('select count(*) from nm_shortage.events')).rows[0].count),0);
  await user(uid);
  const after=await call(2,1,revision,true);
  assert.equal(after.items[0].quantity,1);assert.equal(after.amount_due,140);assert.equal(after.delivery_charge,20);
  await assert.rejects(call(2,1,revision,true),/changed/);
  const after2=await call(2,1,after.updated_at,true);
  assert.deepEqual(after2.items,[fixture[1]]);assert.equal(after2.amount_due,120);
  await assert.rejects(call(3,1,after2.updated_at,true),/last item/);
  await db.exec('reset role');
  assert.deepEqual((await db.query('select stock from public.products order by id')).rows.map(x=>Number(x.stock)),[0,5]);
  assert.equal(Number((await db.query('select count(*) from nm_shortage.events')).rows[0].count),2);
  await db.exec("update public.orders set payment_status='paid'");
  await user(uid);await assert.rejects(call(3,1,after2.updated_at,true),/unpaid/);
 }finally{await db.close();}
});
test('panel limits eligible online COD and sends only IDs, quantity and revision',()=>{
 const user={role:'admin',tenant_id:1,company_code:'NMM001'};
 const order={id:1,tenant_id:1,company_code:'NMM001',customer_id:'customer',idempotency_payload_hash:'hash',updated_at:revision,items:fixture,
  payment_method:'COD',payment_status:'pending',order_status:'pending',status:'pending'};
 assert.equal(canCancelShortage(order,user),true);
 for(const patch of [{payment_status:'paid'},{wallet_applied:1},{order_status:'out_for_delivery'},{invoice_generated:true},{items:[fixture[1]]}])
  assert.equal(canCancelShortage({...order,...patch},user),false);
 assert.equal(canCancelShortage(order,{...user,tenant_id:2}),false);
 const args=itemShortageArgs(order,fixture[0],'1');
 assert.deepEqual(args,{p_order_id:1,p_product_id:2,p_qty:1,p_expected_updated_at:revision,p_apply:false});
 assert.throws(()=>itemShortageArgs(order,fixture[0],'3'),/whole quantity/);
 assert.throws(()=>mergeShortageResult(order,{applied:false},args),/not verified/);
});

test('the actual Orders list projection can offer the server quote without private fields',()=>{
 const view={id:1,tenant_id:1,company_code:'NMM001',updated_at:revision,items:fixture,
   payment_method:'COD',payment_status:'pending',order_status:'pending'};
 const admin={role:'admin',tenant_id:1,company_code:'NMM001'};
 assert.equal(canCancelShortage(view,admin),true);
 assert.equal(canCancelShortage({...view,invoice_generated:true},admin),false);
 assert.equal(canCancelShortage({...view,payment_status:'paid'},admin),false);
 assert.equal(canCancelShortage({...view,order_status:'out_for_delivery'},admin),false);
 assert.equal(canCancelShortage(view,{...admin,role:'cashier'}),false);
 assert.equal(itemShortageArgs(view,fixture[0],'1').p_apply,false);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
const migration=readFileSync(new URL('./order-contact-corrections.sql',import.meta.url),'utf8');
const owner='11111111-1111-4111-8111-111111111111';
const other='22222222-2222-4222-8222-222222222222';
const cashier='33333333-3333-4333-8333-333333333333';
const stamp='2026-12-22T05:00:00+00:00';
const contact={name:'Fixture corrected',mobile:'9999999999',address:'Lane 5, 212207'};
test('order correction is scoped, financially immutable, audited and concurrency safe',async t=>{
 const db=new PGlite();
 t.after(()=>db.close());
 await db.exec(`
   create role anon; create role authenticated;
   create schema auth;create schema nm_order_history;
   create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
   grant usage on schema auth to authenticated,anon;
   create table public.companies (id bigint, company_code text,is_active boolean,status text);
   create table public.admin_users(auth_user_id uuid,tenant_id bigint,company_code text,is_active boolean,status text,role text);
   create table public.orders(
     id bigint primary key,tenant_id bigint,company_code text,
     total_amount numeric,total numeric,subtotal numeric,discount numeric,total_gst numeric,cgst_amount numeric,
     sgst_amount numeric,igst_amount numeric,cess_amount numeric,round_off numeric,wallet_applied numeric,amount_due numeric,
     payment_method text,payment_mode text,payment_status text,delivery_charge numeric,packaging_charge numeric,
     offer_discount numeric,coupon_discount numeric,points_discount numeric,manual_discount_value numeric,manual_discount_type text,
     items jsonb,gst_pricing_mode text,pos_seller_gstin text,pos_supply_state text,
     customer_name varchar(100),user_mobile varchar(20),customer_phone text,delivery_address text,shipping_address text,pincode text,landmark text,
     status text,order_status text,admin_archived_at timestamptz,is_deleted boolean,
     invoice_generated boolean,invoice_printed_at timestamptz,updated_at timestamptz,notes text
   );
   grant select,update on public.orders to authenticated;
   insert into public.companies values(1,'NM',true,'active'),(2,'OTHER',true,'active');
   insert into public.admin_users values('${owner}',1,'NM',true,'active','sales_manager'),
     ('${other}',2,'OTHER',true,'active','super_admin'),('${cashier}',1,'NM',true,'active','cashier');
   insert into public.orders(id,tenant_id,company_code,total_amount,payment_method,payment_status,cgst_amount,sgst_amount,customer_name,user_mobile,
     delivery_address,shipping_address,pincode,status,order_status,updated_at,invoice_generated,admin_archived_at)
   values
    (1,1,'NM',52,'Cash','pending',0.72,0.71,'Fixture','8888888888','Old Lane','Old Lane','212207','confirmed','confirmed','${stamp}',false,null),
    (2,1,'NM',52,'UPI','paid',0.72,0.71,'Fixture','8888888888','Old Lane',null,'212207','confirmed','confirmed','${stamp}',false,null),
    (3,1,'NM',52,'Cash','pending',0.72,0.71,'Fixture','8888888888','Old Lane',null,'212207','out_for_delivery','out_for_delivery','${stamp}',false,null),
    (4,1,'NM',52,'Cash','pending',0.72,0.71,'Fixture','8888888888','Old Lane',null,'212207','confirmed','confirmed','${stamp}',true,null),
    (5,1,'NM',52,'Cash','pending',0.72,0.71,'Fixture','8888888888','Old Lane',null,'212207','confirmed','confirmed','${stamp}',false,now()),
    (6,2,'OTHER',52,'Cash','pending',0.72,0.71,'Fixture','8888888888','Old Lane',null,'212207','confirmed','confirmed','${stamp}',false,null);
   create function public.trusted_payment_fixture() returns void security definer language sql
     set search_path='' as $$update public.orders set payment_status='paid' where id=6$$;
 `);
 await db.exec(migration);
 const auth=async(id=owner,role='authenticated')=>{
   await db.exec('reset role');
   await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);
   await db.exec('set role '+role);
 };
 const correct=async(id=1,expected=stamp,data=contact)=>(await db.query(
   'select public.admin_correct_order_contact($1::bigint,$2::timestamptz,$3::jsonb) result',[id,expected,JSON.stringify(data)])).rows[0].result;
 await auth();
 await assert.rejects(db.exec("update public.orders set total_amount=1 where id=2"),{code:'42501'});
 await assert.rejects(db.exec("update public.orders set payment_status='paid' where id=1"),{code:'42501'});
 await assert.rejects(db.exec("update public.orders set payment_method='Card' where id=1"),{code:'42501'});
 await assert.rejects(db.exec("update public.orders set customer_name='bypass' where id=1"),{code:'42501'});
 await db.exec("update public.orders set notes='left intact' where id=1");
 await assert.rejects(correct(1,stamp,{...contact,total_amount:'0'}),{code:'22023'});
 await assert.rejects(correct(1,stamp,{...contact,address:'Different town 226001'}),{code:'22023'});
 await assert.rejects(correct(1,stamp,{...contact,mobile:'broken'}),{code:'22023'});
 await assert.rejects(correct(6),{code:'42501'});
 for (const id of [2,3,4,5]) await assert.rejects(correct(id),{code:'NC002'});
 const saved=await correct();
 assert.equal(saved.id,'1');
 assert.equal(saved.user_mobile,contact.mobile);
 assert.equal(saved.customer_phone,contact.mobile);
 assert.equal(saved.delivery_address,contact.address);
 assert.equal(saved.shipping_address,contact.address);
 assert.equal(saved.total_amount,undefined);
 await assert.rejects(correct(),{code:'NC001'});
 assert.deepEqual(await correct(1,saved.updated_at),saved);
 await assert.rejects(db.query('select * from nm_order_history.contact_corrections'),{code:'42501'});
 await db.query('select public.trusted_payment_fixture()');
 await db.exec('reset role');
 const row=(await db.query('select * from public.orders where id=1')).rows[0];
 assert.deepEqual([row.total_amount,row.payment_method,row.payment_status,row.cgst_amount,row.sgst_amount,row.pincode,row.notes],
   ['52','Cash','pending','0.72','0.71','212207','left intact']);
 assert.equal((await db.query('select payment_status from public.orders where id=6')).rows[0].payment_status,'paid');
 const audit=(await db.query('select actor,before_contact,after_contact from nm_order_history.contact_corrections')).rows;
 assert.deepEqual(audit,[{actor:owner,before_contact:{name:'Fixture',mobile:'8888888888',address:'Old Lane'},after_contact:contact}]);
 for (const id of [cashier,other,'']){await auth(id);await assert.rejects(correct(),{code:'42501'});}
 await auth(owner,'anon');await assert.rejects(correct(),{code:'42501'});
});

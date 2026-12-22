import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const read=url=>readFileSync(new URL(url,import.meta.url),'utf8');
const db=new PGlite();
try {
  await db.exec(read('../store-fixture.sql'));
  await db.exec(`
    create schema nm_settlement;
    create table auth.users(id uuid primary key);
    insert into auth.users select auth_user_id from admin_users;
    create function nm_settlement.cashier(t bigint,c text) returns bigint language plpgsql stable as $$
    declare a bigint;
    begin select id into a from public.admin_users where auth_user_id=auth.uid() and tenant_id=t and company_code=c;
      if not found then raise exception 'POS_RETRY_NOT_AUTHORIZED'; end if;
      return a;
    end $$;
    alter table orders add column is_deleted bool, add column order_type text default 'pos_counter', add column status text default 'delivered',
      add column order_status text, add column order_number text default 'TEST', add column cashier_admin_user_id bigint default 1,
      add column delivery_charge numeric, add column cess_amount numeric;
    alter table products alter column stock type numeric, add column updated_at timestamptz, add column is_deleted bool;
    create table order_items(id bigint primary key,tenant_id bigint,company_code text,order_id bigint, product_id bigint,
      quantity numeric,qty numeric,product_name text,is_returned boolean,total numeric,rate numeric,
      price numeric,discount_amount numeric,gst_amount numeric,gst_percent numeric);
    create table inventory_logs(tenant_id bigint NOT NULL, company_code text NOT NULL, product_id bigint, old_stock numeric,
      new_stock numeric,change_qty numeric, change_type text NOT NULL, reference_id bigint, admin_user_id bigint,narration text);
    create table nm_settlement.receipts(tenant text,company text,order_id bigint,cash numeric,upi numeric,card numeric);
  `);
  await db.exec(read('../../supabase/legacy-sql/20261020__pos_step7_returns_refunds_shifts.sql'));
  await db.exec(read('./partial-returns.sql'));
  await db.exec(read('./return-report.sql'));
  await db.exec(`
    insert into orders(tenant_id,company_code,total_amount,payment_status) values (1,'A',100,'paid'),(2,'B',100,'paid'),(1,'A',110,'paid'),(1,'A',100,'paid');
    insert into order_items(id,tenant_id,company_code,order_id,product_id,quantity,product_name,total,rate,gst_amount)
    values(1,1,'A',1,1,3,'Coffee',100,33.33,12),(2,2,'B',2,2,3,'Coffee',100,33.33,12),
      (3,1,'A',3,1,3,'Coffee',100,33.33,12),(4,1,'A',4,1,3,'Coffee',100,33.33,12),
      (5,1,'A',4,2,1,'Wrong-store product',0,0,0);
    insert into nm_settlement.receipts values ('1','A',1,0,100,0),('2','B',2,100,0,0),('1','A',3,40,70,0),('1','A',4,100,0,0);
  `);
  const one=async (sql,args=[])=>(await db.query(sql,args)).rows[0].v;
  const login=async id=>{await db.exec('reset role; set role authenticated'); await db.query(
    "select set_config('fixture.user_id',$1,false)",['00000000-0000-0000-0000-00000000000'+id]);};
  const details=(id=1)=>one("select public.pos_counter_return_details(1,'A',$1) v",[id]);
  const save=(qty,key=crypto.randomUUID(),restock=true,reason='Customer return',order=1,id=order)=>
    one("select public.pos_counter_return_save(1,'A',$1,$2::jsonb,$3,$4) v",[
      order,JSON.stringify([{id:String(id),qty,restock}]),reason,key
    ]);
  await login(1); await assert.rejects(details(),/NOT_AUTHORIZED/);
  await login(6); await assert.rejects(details(),/NOT_AUTHORIZED/);
  await login(2); await assert.rejects(details(2),/BILL_UNAVAILABLE/);
  await assert.rejects(save(1,undefined,false,undefined,3),/TENDER_UNSUPPORTED/);
  await assert.rejects(save(1,undefined,true,'Damaged item'),/RETURN_INVALID/);
  await assert.rejects(save(0.0001),/RETURN_INVALID/);
  await assert.rejects(save(1,undefined,true,undefined,4,5),/STOCK_UNAVAILABLE/);
  const key=crypto.randomUUID();
  assert.equal((await details()).lines[0].remaining,3);
  const first=await save(1,key);
  assert.equal(first.amount,33.33); assert.equal(first.refund_status,'pending');assert.equal(first.method,'upi');
  assert.equal((await save(1,key)).id,first.id);
  await assert.rejects(save(2,key),/REQUEST_CONFLICT/);
  await assert.rejects(save(3),/TOO_MANY/);
  assert.equal((await save(1,undefined,false,'Damaged item')).amount,33.34);
  assert.equal((await save(1,undefined,false)).amount,33.33);
  assert.equal((await details()).lines[0].remaining,0);
  await db.exec('reset role');
  assert.equal(Number(await one('select stock v from products where id=1')),11);
  assert.equal(Number(await one('select count(*) v from inventory_logs')),1);
  assert.equal(Number(await one('select count(*) v from pos_returns')),3);
  assert.equal(Number(await one('select sum(amount) v from pos_refund_requests')),100);
  await db.exec(`update pos_returns set created_at='2026-12-21 18:30:00+00' where id=${first.id};
    update pos_returns set created_at='2026-12-22 18:30:00+00' where id<>${first.id};`);
  await login(2);
  assert.deepEqual(await one("select pos_counter_return_totals(1,'A','2026-12-22','2026-12-23') v"),
    [{day:'2026-12-22',count:1,amount:33.33,pending:33.33}]);
  await assert.rejects(one("select pos_counter_return_totals(1,'A','2026-11-01','2027-01-01') v"),/REPORT_DATES/);
  await db.exec('reset role; set role anon');
  await assert.rejects(details(),/permission denied/);
  console.log('PASS: scoped access, prior quantity, safe replay, damaged stock, pending refunds, paise reconciliation and rollback.');
} finally { await db.close(); }

import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const db=new PGlite();
const one=async(sql)=>(await db.query(sql)).rows[0]?.v;
try {
  await db.exec(`
    create role anon; create role authenticated;
    create schema auth; create schema nm_settlement; create schema nm_credit;
    create function auth.uid() returns uuid language sql stable as $$select '00000000-0000-0000-0000-000000000001'::uuid$$;
    create table admin_users(id bigint,auth_user_id uuid,tenant_id bigint,company_code text,is_active bool,status text,role text);
    insert into admin_users values(1,auth.uid(),1,'NM',true,'active','admin');
    create function nm_settlement.may_manage_product_cost(bigint,text) returns boolean language sql as $$select $1=1 and $2='NM'$$;
    create function nm_credit.manager(bigint,text) returns bigint language sql as $$select 1::bigint$$;
    create table products(id bigint primary key,tenant_id bigint,company_code text,brand_id bigint,category_id bigint,
      subcategory_id bigint,cess_percent numeric,cess numeric,cess_pct numeric,gst_percent numeric,hsn_code text,hsncode text);
    insert into products values(1,1,'NM',null,null,null,0,0,0,18,'0902',null),(2,1,'NM',null,null,null,2,0,0,18,'0902',null);
    create table nm_settlement.product_costs(product_id bigint primary key,purchase_rate numeric,purcrate numeric,cost_price numeric);
    insert into nm_settlement.product_costs values(1,50,null,null);
    create table orders(id bigint primary key,tenant_id bigint,company_code text,order_type text,pos_seller_gstin text,
      pos_supply_state text,igst_amount numeric,cgst_amount numeric,sgst_amount numeric,order_number text,
      payment_status text,order_status text,created_at timestamptz default now());
    create table order_items(id bigint primary key,order_id bigint,tenant_id bigint,company_code text,product_id bigint,
      quantity numeric,qty numeric,total numeric,gst_amount numeric,gst_percent numeric,hsn_code_snapshot text,product_name text);
    create table nm_settlement.pos_sale_line_snapshots(line_id bigint primary key,order_id bigint,tenant_id bigint,
      company_code text,product_id bigint,brand_id bigint,category_id bigint,subcategory_id bigint,
      recorded_purchase_rate numeric,cost_basis_verified boolean default false);
    create function nm_settlement.capture_pos_sale_line() returns trigger language plpgsql as $$begin return new; end$$;
    create trigger capture_pos_sale_line after insert on order_items for each row execute function nm_settlement.capture_pos_sale_line();
  `);
  const fixtureHash=await one("select md5(replace(pg_get_functiondef('nm_settlement.capture_pos_sale_line()'::regprocedure),chr(13),'')) v");
  await db.exec(readFileSync(new URL('./tax-cost.sql',import.meta.url),'utf8')
    .replace('8cb969ce1e9ccd846bfb83852aacdfbb',fixtureHash));
  await db.exec("insert into orders values(1,1,'NM','pos_counter','09ABCDE1234F1Z5','09',0,9,9,'B1','paid','delivered',now());");
  const insert=(id,p)=>db.exec(`insert into order_items values(${id},1,1,'NM',${p},1,null,118,18,18,'0902','Tea')`);
  await insert(1,1);
  assert.equal(await one('select recorded_purchase_rate v from nm_settlement.pos_sale_line_snapshots where line_id=1'),'50');
  await db.exec("select pos_verify_unit_cost(1,'NM',1,40)");
  await insert(2,1);
  assert.equal(await one('select cost_basis_verified v from nm_settlement.pos_sale_line_snapshots where line_id=2'),true);
  assert.equal(await one('select cgst_amount v from nm_settlement.pos_sale_line_snapshots where line_id=2'),'9.00');
  assert.equal((await one("select pos_counter_cost_report(1,'NM',current_date,current_date) v")).length,2);
  assert.equal((await one("select pos_counter_tax_report(1,'NM',current_date,current_date) v")).length,2);
  await assert.rejects(insert(3,2),/POS_CESS_REVIEW_REQUIRED/);
  await db.exec('update nm_settlement.product_costs set purchase_rate=60 where product_id=1');
  assert.equal(Number(await one('select count(*) v from nm_settlement.pos_verified_cost_basis')),0);
  await assert.rejects(db.exec("select pos_verify_unit_cost(2,'OTHER',1,10)"),/COST_ACCESS_DENIED/);
  console.log('PASS: cost snapshots, tax split, cess guard, invalidation and scope.');
} finally {await db.close();}

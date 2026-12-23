import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const sql = await readFile(new URL('./purchase-entry.sql', import.meta.url), 'utf8');
const db = new PGlite();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated;
  CREATE SCHEMA auth; CREATE SCHEMA nm_settlement;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
    $$SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
  CREATE TABLE admin_users(id bigint PRIMARY KEY, tenant_id bigint, company_code text, role text, auth_user_id uuid);
  CREATE FUNCTION nm_settlement.cashier(t bigint,c text) RETURNS bigint LANGUAGE plpgsql AS $$
  DECLARE a bigint;
  BEGIN SELECT id INTO STRICT a FROM public.admin_users WHERE tenant_id=t AND company_code=c AND auth_user_id=auth.uid(); RETURN a;
  EXCEPTION WHEN NO_DATA_FOUND THEN RAISE EXCEPTION 'POS_RETRY_NOT_AUTHORIZED';
  END $$;
  CREATE TABLE account_master(id bigint PRIMARY KEY,tenant_id bigint,company_code text,account_type text,is_active bool,is_deleted bool);
  CREATE TABLE products(id bigint PRIMARY KEY,tenant_id bigint,company_code text,name text,itname text,barcode varchar(50),
    stock numeric(12,3),opstock numeric(12,3),is_active bool,is_deleted bool,updated_at timestamptz DEFAULT now());
  CREATE TABLE purchases(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,tenant_id bigint NOT NULL,company_code varchar(16) NOT NULL,supplier_id bigint,
    invoice_number varchar(50),invoice_date date,subtotal numeric(14,2),gst_amount numeric(14,2),discount_amount numeric(14,2),round_off numeric(10,2),
    total_amount numeric(14,2),paid_amount numeric(14,2),balance_due numeric(14,2),tax_type text,notes text,status text,payment_status text,
    admin_user_id bigint,is_deleted bool);
  CREATE TABLE purchase_items(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,tenant_id bigint NOT NULL,company_code varchar(16) NOT NULL,
    purchase_id bigint NOT NULL REFERENCES public.purchases(id),product_id bigint,product_name_snapshot varchar(200),quantity numeric(12,3),rate numeric(12,2),
    gst_percent numeric(5,2),gst_amount numeric(12,2),discount_percent numeric(5,2),discount_amount numeric(12,2),total numeric(14,2));
  CREATE TABLE inventory_logs(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,tenant_id bigint NOT NULL,company_code varchar(16) NOT NULL,
    product_id bigint NOT NULL, old_stock numeric(12,3),new_stock numeric(12,3),change_qty numeric(12,3) NOT NULL,change_type varchar(20) NOT NULL,
    reference_id bigint,reference_number varchar(50),admin_user_id bigint,narration text);
  INSERT INTO admin_users VALUES (7,1,'NMM001','admin','00000000-0000-0000-0000-000000000001'),
    (8,1,'NMM001','cashier','00000000-0000-0000-0000-000000000002'),
    (9,2,'OTHER','manager','00000000-0000-0000-0000-000000000003');
  INSERT INTO account_master VALUES (10,1,'NMM001','Supplier',true,false), (11,1,'NMM001','Supplier',true,false),
   (20,2,'OTHER','Supplier',true,false);
  INSERT INTO products(id,tenant_id,company_code,name,barcode,stock,opstock,is_active,is_deleted) VALUES
    (100,1,'NMM001','Dal','000012',5,2,true,false),(101,1,'NMM001','Rice','000013',999999999,1,true,false),
    (200,2,'OTHER','Outside','007',4,4,true,false);
  GRANT SELECT,INSERT,UPDATE,DELETE ON purchases,purchase_items TO anon,authenticated;
  BEGIN;
  ${sql}
  COMMIT;
`);
const query = (sql,params=[]) => db.query(sql,params).then(x=>x.rows);
const login = id => query("select set_config('request.jwt.claim.sub',$1,false)", [id ? '00000000-0000-0000-0000-00000000000'+id : '']);
const payload = (header={}, items = [
  {product_id:100,quantity:2,rate:10,gst_percent:5,batch_number:' Lot A ',expiry_date:'2099-02-01'},
  {product_id:100,quantity:1.125,rate:10,gst_percent:5,batch_number:'Lot B'}
]) => ({purchase_header:{tenant_id:1,company_code:'NMM001',supplier_id:10,invoice_number:'ABC-10',invoice_date:'2026-12-23',
  paid_amount:5,subtotal:31.25,gst_amount:1.56,total_amount:32.81,tax_type:'Exclude',...header},items});
const save = (p,fn='create_purchase_entry_v2') => query(`SELECT public.${fn}($1::jsonb) AS saved`,[JSON.stringify(p)]).then(rows=>rows[0].saved);
const counts = () => query('select (select count(*)::int from purchases) invoices,(select count(*)::int from purchase_items) lines,(select count(*)::int from inventory_logs) moves,(select stock::float from products where id=100) stock');

test('AppHost-like purchase: persists receipt snapshots, strictly scoped, atomic ledger and duplicate protection',async () => {
  assert.deepEqual(await query("select has_function_privilege('anon','public.create_purchase_entry_v2(jsonb)','execute') allowed"),[{allowed:false}]);
  assert.deepEqual(await query("select has_table_privilege('anon','public.purchase_items','select') anon_read,has_table_privilege('authenticated','public.purchases','select') report_read,has_table_privilege('authenticated','public.purchase_items','insert') direct_write"),[{anon_read:false,report_read:true,direct_write:false}]);
  await login(null);
  await assert.rejects(save(payload()),/PURCHASE_NOT_AUTHORIZED/);
  await login(2);
  await assert.rejects(save(payload()),/PURCHASE_NOT_AUTHORIZED/);
  await login(3);
  await assert.rejects(save(payload()),/POS_RETRY_NOT_AUTHORIZED/);
  await login(1);
  await db.exec('SET ROLE authenticated');
  const saved=await save(payload());
  await db.exec('RESET ROLE');
  assert.equal(saved.item_count,2);
  assert.equal(saved.total_amount,32.81);
  assert.deepEqual(await counts(),[{invoices:1,lines:2,moves:2,stock:8.125}]);
  assert.deepEqual(await query('select barcode_snapshot,batch_number,expiry_date::text,quantity::float,rate::float from purchase_items order by id'),[
    {barcode_snapshot:'000012',batch_number:'Lot A',expiry_date:'2099-02-01',quantity:2,rate:10},
    {barcode_snapshot:'000012',batch_number:'Lot B',expiry_date:null,quantity:1.125,rate:10}
  ]);
  assert.deepEqual(await query('select opstock::float from products where id=100'),[{opstock:2}]);
  assert.deepEqual(await query('select admin_user_id::int, balance_due::float from purchases'),[{admin_user_id:7,balance_due:27.81}]);
  await assert.rejects(save(payload({invoice_number:' abc-10 '}),'create_purchase_atomic'),/DUPLICATE_PURCHASE_INVOICE/);
  assert.deepEqual(await counts(),[{invoices:1,lines:2,moves:2,stock:8.125}]);
  await save(payload({invoice_date:'2027-04-01'}));
  await save(payload({supplier_id:11}));
  const before=await counts();
  const [,line]=payload().items;
  await assert.rejects(save(payload({invoice_number:'INVALID EXPIRY'},[{...line,expiry_date:'2020-01-01'}])),/INVALID_PURCHASE_EXPIRY/);
  await assert.rejects(save(payload({invoice_number:'DUPLICATE BATCH'},[line,{...line,batch_number:'lot b'}])),/DUPLICATE_PURCHASE_BATCH/);
  await assert.rejects(save(payload({invoice_number:'WRONG TOTAL',total_amount:1})),/INVALID_PURCHASE_TOTALS/);
  await assert.rejects(save(payload({invoice_number:'CROSS STORE'},[{...line,product_id:200}])),/INVALID_PURCHASE_PRODUCT/);
  await assert.rejects(save(payload({invoice_number:'ROLLBACK'},[payload().items[0],{...line,product_id:101}])),/INVALID_PURCHASE_STOCK_TOTAL/);
  assert.deepEqual(await counts(),before);
  assert.deepEqual(await query('select stock::float from products where id=200'),[{stock:4}]);
  await db.close();
});

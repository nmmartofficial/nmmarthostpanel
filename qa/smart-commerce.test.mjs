import {PGlite} from '@electric-sql/pglite';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const db=new PGlite();
const one=async(q,args=[])=>(await db.query(q,args)).rows[0].v;
try {
  await db.exec(`create role anon; create role authenticated; create role service_role;
    create schema auth;
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
    create table companies(id bigint,company_code text,is_active boolean,status text);
    create table admin_users(tenant_id bigint,company_code text,auth_user_id uuid,is_active boolean,status text,role text);
    create table products(id bigint,tenant_id bigint,company_code text,name text,barcode text,category_id bigint,is_active boolean,stock numeric);
    create table orders(id bigint,tenant_id bigint,company_code text,customer_id uuid,created_at timestamptz,items jsonb,cancelled_at timestamptz);
    create table order_items(order_id bigint,tenant_id bigint,company_code text,product_id bigint,is_returned boolean);
    insert into companies values(1,'A',true,'active'),(2,'B',true,'active');
    insert into admin_users values(1,'A','11111111-1111-1111-1111-111111111111',true,'active','admin');
    insert into products values(12,1,'A','Milk','123',4,true,5),(13,1,'A','Doodh','456',4,true,5),
    (14,2,'B','Milk','789',4,true,5);
    insert into orders(id,tenant_id,company_code,customer_id,created_at,items) values
    (1,1,'A','11111111-1111-1111-1111-111111111111',now(),'[{"product_id":13},{"product_id":"invalid"}]');
    insert into order_items values(1,1,'A',12,false);`);
  await db.exec(readFileSync(new URL('./smart-commerce.sql',import.meta.url),'utf8'));
  await db.exec(readFileSync(new URL('./smart-buy-again-fix.sql',import.meta.url),'utf8'));
  await assert.rejects(()=>one("select manage_smart_commerce(1,'A') v"));
  await db.exec("select set_config('test.uid','11111111-1111-1111-1111-111111111111',false)");
  let state=await one("select manage_smart_commerce(1,'A') v");
  const c=state.live;
  assert.equal(await one('select valid_smart_commerce($1::jsonb) v',[JSON.stringify(c)]),true);
  c.synonyms=[['milk','doodh']];c.substitutions=[{product:'12',alternatives:['13','14']}];
  c.recommendations={enabled:true,limit:6};
  c.delivery={enabled:true,slots:[{day:1,start:'09:00',end:'12:00',capacity:1}]};
  assert.equal(await one('select valid_smart_commerce($1::jsonb) v',[JSON.stringify({...c,version:2})]),false);
  state=await one("select manage_smart_commerce(1,'A','draft',$1,$2::jsonb) v",[state.revision,JSON.stringify(c)]);
  assert.deepEqual(state.live.synonyms,[]);
  await assert.rejects(()=>one("select manage_smart_commerce(1,'A','publish',0,$1::jsonb) v",[JSON.stringify(c)]));
  state=await one("select manage_smart_commerce(1,'A','publish',$1,$2::jsonb) v",[state.revision,JSON.stringify(c)]);
  assert.equal(state.history.length,1);
  await assert.rejects(()=>one("select manage_smart_commerce(2,'B') v"));
  assert.equal(await one("select count(*)::int v from smart_catalog_search(1,'A','milk')"),2);
  assert.equal(await one("select count(*)::int v from smart_substitutes(1,'A',12)"),1);
  assert.equal(await one("select count(*)::int v from smart_related(1,'A',12)"),1);
  assert.equal(await one("select count(*)::int v from smart_buy_again(1,'A')"),2);
  const day=await one("with d as (select (now() at time zone 'Asia/Kolkata')::date+7 x) select (x+((8-extract(isodow from x)::int)%7))::text v from d");
  await one("select hold_smart_slot(1,'A',$1::date,'09:00','00000000-0000-0000-0000-000000000001') v",[day]);
  await assert.rejects(()=>one("select hold_smart_slot(1,'A',$1::date,'09:00','00000000-0000-0000-0000-000000000002') v",[day]));
  assert.equal(await one("select finish_smart_slot('00000000-0000-0000-0000-000000000001','order-1') v"),true);
  console.log('PASS: validation, authorization, draft/publish, scoped catalog, buy again and slot capacity.');
} finally {await db.close();}

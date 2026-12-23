import { PGlite } from '@electric-sql/pglite';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const db=new PGlite();
const one=async(sql)=>(await db.query(sql)).rows[0].v;
try {
 await db.exec(`
   create role anon; create role authenticated;
   create schema auth; create schema nm_settlement;
   create function auth.uid() returns uuid stable language sql as $$select nullif(current_setting('qa.uid',true),'')::uuid$$;
   grant usage on schema auth to authenticated,anon;
   create table public.companies(id bigint primary key,company_code text,is_active bool,status text);
   create table public.admin_users(id bigint primary key,tenant_id bigint,company_code text,auth_user_id uuid,is_active bool,status text,role text);
   create table public.products(id bigint primary key,tenant_id bigint,company_code text,
    purchase_rate numeric default 0,purcrate numeric default 0,cost_price numeric,
    sale_rate numeric,stock numeric,gst numeric, updated_at timestamptz default now());
   create function public.bad() returns trigger language plpgsql as $$
    begin if new.gst is null then return null; end if; return new; end $$;
   create function public.tstamp() returns trigger language plpgsql as $$begin new.updated_at:=now(); return new; end$$;
   create trigger trg_block_invalid_products before update on public.products for each row execute function public.bad();
   create trigger products_updated_at before update on public.products for each row execute function public.tstamp();
   insert into companies values(1,'NMM001',true,'active'),(2,'OTHER',true,'active');
   insert into admin_users values(1,1,'NMM001','00000000-0000-0000-0000-000000000001',true,'active','admin'),
       (2,1,'NMM001','00000000-0000-0000-0000-000000000002',true,'active','cashier'),
       (3,2,'OTHER','00000000-0000-0000-0000-000000000003',true,'active','admin');
   insert into products values (1,1,'NMM001',41,42,43,100,-1,0,now()),(2,1,'NMM001',25,0,null,59,0,null,now()),
      (3,2,'OTHER',33,33,33,79,3,0,now());
   create view public.readable_products as select id,tenant_id,company_code,purchase_rate,purcrate,sale_rate from public.products;
   grant select on public.products,public.readable_products to anon,authenticated;
   grant insert,update on public.products to authenticated;
 `);
 await db.exec('BEGIN;'+readFileSync(new URL('./protect-costs.sql',import.meta.url),'utf8')+'COMMIT;');
 const uid=async n=>{await db.exec('reset role;set role authenticated');await db.query("select set_config('qa.uid',$1,false)",['00000000-0000-0000-0000-00000000000'+n]);};
 await db.exec('set role anon');
 for(const name of ['products','readable_products']) assert.equal(await one(`select purchase_rate v from (select * from ${name}) x where id=1`),null);
 assert.equal(Number(await one('select sale_rate v from products where id=2')),59);
 await assert.rejects(one("select nm_admin_product_costs(1,'NMM001',array[1::bigint]) v"),/permission denied/);
 await uid(2);
 assert.deepEqual(await one("select nm_admin_product_costs(1,'NMM001',array[1::bigint]) v"),[]);
 await assert.rejects(db.exec('update products set purchase_rate=77 where id=1'),/restricted/);
 await db.exec('update products set purchase_rate=0,stock=stock+1 where id=1');
 await uid(3);assert.deepEqual(await one("select nm_admin_product_costs(1,'NMM001',array[1::bigint]) v"),[]);
 await uid(1);
 const costs=()=>one("select nm_admin_product_costs(1,'NMM001',array[1::bigint,3::bigint]) v");
 assert.deepEqual(await costs(),[{id:'1',purchase_rate:41,purcrate:42,cost_price:43}]);
 await db.exec('update products set purchase_rate=0 where id=1');
 assert.equal((await costs())[0].purchase_rate,41);
 await assert.rejects(db.exec('update products set purchase_rate=83 where id=1'),/Refresh Item Master/);
 await db.exec(`select set_config('request.headers','{"x-client-info":"nm-private-cost-v1"}',false);
   update products set purchase_rate=83,stock=stock+1 where id=1;`);
 assert.equal((await costs())[0].purchase_rate,83);
 assert.equal(await one('select purchase_rate v from products where id=1'),null);
 assert.equal(Number(await one('select stock v from products where id=1')),1);
 await db.exec("insert into products(id,tenant_id,company_code,purchase_rate,stock,gst) values(9,1,'NMM001',27,1,0)");
 assert.equal((await one("select nm_admin_product_costs(1,'NMM001',array[9::bigint]) v"))[0].purchase_rate,27);
 await db.exec('reset role');
 assert.equal(Number(await one('select count(*) v from nm_settlement.product_costs')),3);
 assert.equal(Number(await one('select purchase_rate v from products where id=3')),33);
 console.log('PASS: compatible wildcard, no anonymous/cashier costs, scoped admin reads, protected cost writes, old stock and legacy values preserved.');
} catch (e) {console.error(e.message,e.detail||'',e.where||'');process.exitCode=1;}
finally {await db.close();}

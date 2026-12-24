import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
const migration=readFileSync(new URL('./master-category-safety.sql',import.meta.url),'utf8');
const admin='11111111-1111-4111-8111-111111111111';
const other='22222222-2222-4222-8222-222222222222';
const cashier='33333333-3333-4333-8333-333333333333';
test('main categories preview scoped links, deactivate non-destructively and reactivate',async t=>{
  const db=new PGlite();
  t.after(()=>db.close());
  await db.exec(`
    create role anon;create role authenticated;create schema auth;
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    create table public.companies(id bigint,company_code text,is_active boolean,status text);
    create table public.admin_users(auth_user_id uuid,tenant_id bigint,company_code text,is_active boolean,status text,role text);
    create table public.categories(id bigint primary key,tenant_id bigint,company_code text,is_active boolean,is_deleted boolean,name text,updated_at timestamptz);
    create table public.subcategories(id bigint primary key,tenant_id bigint,company_code text,category_id bigint references public.categories(id) on delete set null,is_deleted boolean,name text);
    create table public.products(id bigint primary key,tenant_id bigint,company_code text,category_id bigint references public.categories(id) on delete set null,subcategory_id bigint,is_active boolean,is_deleted boolean,name text);
    grant select,update,delete on public.categories to authenticated;
    insert into public.companies values(1,'NM',true,'active'),(2,'OTHER',true,'active');
    insert into public.admin_users values('${admin}',1,'NM',true,'active','inventory_head'),('${other}',2,'OTHER',true,'active','super_admin'),('${cashier}',1,'NM',true,'active','cashier');
    insert into public.categories values(1,1,'NM',true,false,'Grocery',now()),(2,2,'OTHER',true,false,'Other store',now());
    insert into public.subcategories values(10,1,'NM',1,false,'Rice'),(11,1,'NM',1,true,'Deleted child'),(20,2,'OTHER',1,false,'Other store link');
    insert into public.products values(101,1,'NM',1,10,true,false,'Basmati'),(102,1,'NM',null,10,false,false,'Sona Masoori'),
      (103,1,'NM',1,null,true,true,'Deleted product'),(201,2,'OTHER',1,10,true,false,'Other store product');
  `);
  await db.exec(migration);
  const auth=async(id=admin,role='authenticated')=>{
    await db.exec('reset role');
    await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);
    await db.exec('set role '+role);
  };
  const rpc=async(id=1,target=null,preview=null)=>(await db.query('select public.admin_main_category_status($1,$2,$3) result',[id,target,preview])).rows[0].result;

  await auth();
  await assert.rejects(db.exec('delete from public.categories where id=1'),{code:'42501'});
  await assert.rejects(db.exec('update public.categories set is_deleted=true where id=1'),{code:'42501'});
  const preview=await rpc();
  assert.equal(preview.active,true);
  assert.deepEqual(preview.products,{count:2,names:['Basmati','Sona Masoori']});
  assert.deepEqual(preview.subcategories,{count:1,names:['Rice']});
  await assert.rejects(rpc(1,false,null),{code:'MC001'});
  await db.exec('reset role');
  await db.exec("insert into public.products values(104,1,'NM',1,null,true,false,'New linked product')");
  await auth();
  await assert.rejects(rpc(1,false,preview),{code:'MC001'});
  const fresh=await rpc();
  const inactive=await rpc(1,false,fresh);
  assert.equal(inactive.active,false);
  assert.equal(inactive.products.count,3);
  assert.equal((await rpc()).active,false);
  await db.exec('reset role');
  assert.deepEqual((await db.query('select category_id,subcategory_id,is_active,is_deleted from public.products where id=101')).rows,
    [{category_id:1,subcategory_id:10,is_active:true,is_deleted:false}]);
  assert.equal((await db.query('select category_id from public.subcategories where id=10')).rows[0].category_id,1);
  await auth();
  const active=await rpc(1,true,inactive);
  assert.equal(active.active,true);
  await assert.rejects(rpc(2),{code:'42501'});
  for(const uid of [other,cashier,'']){await auth(uid);await assert.rejects(rpc(),{code:'42501'});}
  await auth(admin,'anon');await assert.rejects(rpc(),{code:'42501'});
});

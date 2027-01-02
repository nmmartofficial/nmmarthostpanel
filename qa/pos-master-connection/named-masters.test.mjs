import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

test('four named masters enforce store identity, uniqueness, revision and no hard deletion',async t=>{
  const db=new PGlite();t.after(()=>db.close());
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated;
    CREATE SCHEMA auth; CREATE SCHEMA nm_access;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
      $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    GRANT USAGE ON SCHEMA public,auth,nm_access TO authenticated,anon;
    CREATE TABLE auth.test_staff (uid uuid, tenant bigint, company text, role text, active boolean);
    INSERT INTO auth.test_staff VALUES
      ('00000000-0000-0000-0000-000000000001',1,'NMM001','admin',true),
      ('00000000-0000-0000-0000-000000000002',2,'OTHER','admin',true),
      ('00000000-0000-0000-0000-000000000003',1,'NMM001','cashier',true),
      ('00000000-0000-0000-0000-000000000004',1,'NMM001','admin',false);
    CREATE FUNCTION nm_access.is_admin(t bigint,c text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
      AS $$ SELECT EXISTS (SELECT FROM auth.test_staff s WHERE s.uid=auth.uid() AND s.tenant=t
        AND s.company=c AND s.role IN ('admin','super_admin') AND s.active) $$;
    REVOKE ALL ON FUNCTION nm_access.is_admin(bigint,text) FROM public;
    GRANT EXECUTE ON FUNCTION nm_access.is_admin(bigint,text) TO authenticated;`);
  await db.exec(`create table public.products(id bigint primary key,tenant_id bigint,company_code text,is_active boolean,is_deleted boolean);
    insert into public.products values(101,1,'NMM001',true,false),(102,2,'OTHER',true,false),(103,1,'NMM001',false,false);
    grant select on public.products to authenticated;`);
  assert.equal((await db.query("select to_regprocedure('nm_access.pos_named_master_revision()') as fn")).rows[0].fn,null);
  await db.exec(await readFile(new URL('./pos-item-rate-mappings.sql',import.meta.url),'utf8'));
  await db.exec(await readFile(new URL('./pos-named-masters.sql',import.meta.url),'utf8'));

  const as=async (role,n)=>db.exec(`RESET ROLE; SET ROLE ${role}; SET request.jwt.claim.sub='00000000-0000-0000-0000-00000000000${n}'`);
  const table='public.pos_named_masters';
  const insert=(kind,name)=>db.query(`insert into ${table}(tenant_id,company_code,kind,name) values (1,'NMM001',$1,$2) returning id,revision,name,updated_by`,[kind,name]);
  await as('authenticated',1);
  const size=(await insert('size','Full')).rows[0];
  assert.equal(size.revision,1);
  assert.equal(size.updated_by,'00000000-0000-0000-0000-000000000001');
  await insert('branch','Main'); await insert('customer_type','Retail');
  await db.query(`insert into ${table}(tenant_id,company_code,kind,name,printer_label) values (1,'NMM001','counter','Counter 1','Verified device label')`);
  await assert.rejects(insert('size',' full '));
  await assert.rejects(insert('size','full'));
  await assert.rejects(db.query(`insert into ${table}(tenant_id,company_code,kind,name,printer_label) values (1,'NMM001','size','Half','printer')`));
  await assert.rejects(db.query(`insert into ${table}(tenant_id,company_code,kind,name) values (2,'OTHER','size','Half')`));
  await assert.rejects(db.query(`update ${table} set tenant_id=2 where id=$1`,[size.id]));
  await assert.rejects(db.query(`delete from ${table} where id=$1`,[size.id]));
  const renamed=await db.query(`update ${table} set name='Bulk' where id=$1 and revision=1 returning revision`,[size.id]);
  assert.equal(renamed.rows[0].revision,2);
  assert.equal((await db.query(`update ${table} set name='Stale' where id=$1 and revision=1 returning id`,[size.id])).rows.length,0);
  const deactivated=await db.query(`update ${table} set is_active=false where id=$1 and revision=2 returning is_active,revision`,[size.id]);
  assert.deepEqual(deactivated.rows,[{is_active:false,revision:3}]);
  for(const actor of [2,3,4]){
    await as('authenticated',actor);
    assert.equal((await db.query(`select * from ${table}`)).rows.length,0);
    assert.equal((await db.query(`update ${table} set name='Wrong store' where id=$1 returning id`,[size.id])).rows.length,0);
    await assert.rejects(insert('size','Other'));
  }
  await as('authenticated',1);
  const rateTable='public.pos_item_rate_mappings';
  const addRate=(productId,tiers)=>db.query(`insert into ${rateTable}(tenant_id,company_code,product_id,tiers)
    values (1,'NMM001',$1,$2::jsonb) returning id,revision`,[productId,JSON.stringify(tiers)]);
  const tiers=[{qty:2,rate:40,discount:5},{qty:5,rate:35,discount:0}];
  assert.equal((await db.query(`select * from ${rateTable}`)).rows.length,0);
  await assert.rejects(addRate(102,tiers));
  await assert.rejects(addRate(103,tiers));
  await assert.rejects(addRate(101,[...tiers,tiers[0]]));
  await assert.rejects(addRate(101,[{qty:2,rate:40,discount:105}]));
  await assert.rejects(addRate(101,[{qty:2,rate:40}]));
  const savedRate=(await addRate(101,tiers)).rows[0];
  assert.deepEqual((await db.query(`select tiers from ${rateTable} where id=$1`,[savedRate.id])).rows[0].tiers,tiers);
  await assert.rejects(addRate(101,tiers));
  await assert.rejects(db.query(`update ${rateTable} set product_id=102 where id=$1`,[savedRate.id]));
  assert.equal((await db.query(`update ${rateTable} set is_active=false where id=$1 and revision=1 returning revision`,[savedRate.id])).rows[0].revision,2);
  assert.equal((await db.query(`select * from ${rateTable} where is_active`)).rows.length,0);
  await as('authenticated',2);
  assert.equal((await db.query(`select * from ${rateTable}`)).rows.length,0);
  await as('anon',1);
  await assert.rejects(db.query(`select * from ${table}`));
});

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

const admin='10000000-0000-0000-0000-000000000001';
const direct='20000000-0000-0000-0000-000000000001';
const other='20000000-0000-0000-0000-000000000002';
const withoutConsent='20000000-0000-0000-0000-000000000003';
const all='30000000-0000-0000-0000-000000000004';
const first='30000000-0000-0000-0000-000000000001';
const scheduledAfterWithdrawal='30000000-0000-0000-0000-000000000003';
const later='30000000-0000-0000-0000-000000000002';

test('campaign SQL isolates stores, validates audience, supports cancellation and atomically claims due work',async()=>{
 const pg = new PGlite();
 try {
  await pg.exec(`
   create role anon; create role authenticated; create role service_role;
   create schema auth;
   create function auth.uid() returns uuid language sql as $$
   select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
   $$;
   create table auth.users(id uuid primary key,email text);
   create table public.companies(id bigint,company_code text,is_active boolean,status text);
   create table public.admin_users(auth_user_id uuid,tenant_id bigint,company_code text,is_active boolean,status text,role text);
   create table public.customer_auth_links(auth_user_id uuid,tenant_id bigint,company_code text);
   create table public.push_device_tokens(id uuid, user_id uuid,fcm_token text,platform text,is_active boolean);
   insert into public.companies values (1,'NM',true,'active'),(2,'OTHER',true,'active');
   insert into public.admin_users values ('${admin}',1,'NM',true,'active','admin');
   insert into auth.users values ('${direct}','matched@example.test'),('${other}','matched@other.test');
   insert into public.customer_auth_links values ('${direct}',1,'NM'),('${other}',2,'OTHER'),('${withoutConsent}',1,'NM');
   insert into public.push_device_tokens values
    ('40000000-0000-0000-0000-000000000001','${direct}','first-token','android',true),
    ('40000000-0000-0000-0000-000000000002','${other}','other-token','android',true),
    ('40000000-0000-0000-0000-000000000003','${withoutConsent}','no-consent-token','android',true);
  `);
  await pg.exec(await readFile(new URL('../../qa/studio-notifications.sql',import.meta.url),'utf8'));
  await pg.query('select set_config($1,$2,false)',['request.jwt.claim.sub',admin]);
  await pg.exec('set role authenticated');
  await assert.rejects(pg.query("select public.studio_notification_center(2,'OTHER','list')"),/Access denied/);
  await assert.rejects(pg.query('select * from public.studio_notification_campaigns'),/permission denied/);
  await assert.rejects(pg.query('select public.claim_studio_notification()'),/permission denied/);
  const findCustomers=()=>pg.query("select public.studio_notification_center(1,'NM','recipients',p_search=>'matched') as result");
  assert.deepEqual((await findCustomers()).rows[0].result,[]);
  const useIdentity=uid=>pg.query('select set_config($1,$2,false)',['request.jwt.claim.sub',uid]);
  await useIdentity(direct);
  const preference=(value)=>pg.query("select public.studio_promotional_preference(1,'NM',$1) as consent",[value]);
  assert.equal((await preference(null)).rows[0].consent,false);
  await assert.rejects(pg.query("select public.studio_promotional_preference(2,'OTHER',true)"),/Access denied/);
  await assert.rejects(pg.query("select * from public.studio_promotional_consent"),/permission denied/);
  assert.equal((await preference(true)).rows[0].consent,true);
  await useIdentity(other);
  assert.equal((await pg.query("select public.studio_promotional_preference(2,'OTHER',true) as consent")).rows[0].consent,true);
  await useIdentity(admin);
  assert.deepEqual((await findCustomers()).rows[0].result.map(row=>row.id),[direct]);
  const queue="select public.studio_notification_center(1,'NM','enqueue',$1,'Offer','Starts today','/offers',p_recipients=>$2,p_scheduled_at=>$3) as result";
  await assert.rejects(pg.query(queue,[first,[other],null]),/Invalid customer selection/);
  const once=await pg.query(queue,[first,[direct],null]);
  assert.equal(once.rows[0].result.length,1);
  const twice=await pg.query(queue,[first,[direct],null]);
  assert.equal(twice.rows[0].result.length,1);
  await pg.query(queue,[later,[],new Date(Date.now()+86400000).toISOString()]);
  await pg.exec('reset role; set role service_role');
  const claim=await pg.query('select public.claim_studio_notification() as result');
  assert.equal(claim.rows[0].result.id,first);
  assert.deepEqual(claim.rows[0].result.devices.map(row=>row.user_id),[direct]);
  const again=await pg.query('select public.claim_studio_notification() as result');
  assert.equal(again.rows[0].result,null);
  await pg.exec('reset role; set role authenticated');
  await pg.query(queue,[all,[],null]);
  await pg.exec('reset role; set role service_role');
  const allClaim=await pg.query('select public.claim_studio_notification() as result');
  assert.equal(allClaim.rows[0].result.id,all);
  assert.deepEqual(allClaim.rows[0].result.devices.map(row=>row.user_id),[direct]);
  await pg.exec('reset role; set role authenticated');
  await pg.query(queue,[scheduledAfterWithdrawal,[direct],null]);
  await useIdentity(direct);
  assert.equal((await preference(false)).rows[0].consent,false);
  await useIdentity(admin);
  await pg.exec('reset role; set role service_role');
  const afterWithdrawal=await pg.query('select public.claim_studio_notification() as result');
  assert.equal(afterWithdrawal.rows[0].result.id,scheduledAfterWithdrawal);
  assert.deepEqual(afterWithdrawal.rows[0].result.devices,[]);
  await pg.exec('reset role; set role authenticated');
  const cancel=await pg.query("select public.studio_notification_center(1,'NM','cancel',$1) as result",[later]);
  assert.equal(cancel.rows[0].result.find(row=>row.id===later).status,'cancelled');
  await assert.rejects(pg.query("select public.studio_notification_center(1,'NM','cancel',$1)",[first]),/no longer queued/);
 } finally{await pg.close();}
});

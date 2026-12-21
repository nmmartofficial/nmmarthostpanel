import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';

test('Bell isolates stores, preferences and one-use device tests',async()=>{
 const db=new PGlite();
 try{
  await db.exec(readFileSync('qa/store-fixture.sql','utf8'));
  await db.exec(`
   create role service_role;
   create schema net;
   create function net.http_post(url text,body jsonb,timeout_milliseconds int) returns int language sql as $$select 1$$;
   alter table products add column low_stock_threshold numeric default 5, add column name text, add column is_active boolean default true;
   alter table orders add column status text,add column order_status text,add column order_number text;
   create table admin_device_tokens(id uuid,tenant_id bigint,company_code text,auth_user_id uuid,device_token text,platform text,is_active boolean);
   insert into admin_device_tokens select auth_user_id,tenant_id,company_code,auth_user_id,'fake','web',true from admin_users where id in (3,6);
  `);
  await db.exec(readFileSync('qa/admin-bell.sql','utf8'));
  const sql=async q=>(await db.query(q)).rows;
  const center=async(args='')=>(await sql("select bell_center(1,'A'"+args+") as value"))[0].value;
  const targets=()=>sql("select * from bell_targets(1,'A','new_order',null,null)");
  assert.equal((await targets()).length,1);
  await db.exec(`insert into orders(tenant_id,company_code,total_amount) values(1,'A',20);
   update orders set order_status='Cancelled';update orders set status='cancelled';
   update products set stock=5; update products set stock=2;
   set role authenticated;set fixture.user_id='00000000-0000-0000-0000-000000000006'`);
  await assert.rejects(center(),/Access denied/);
  await db.exec("set fixture.user_id='00000000-0000-0000-0000-000000000003'");
  const {preferences,events}=await center();
  assert.deepEqual(events.map(x=>x.kind),['low_stock','cancelled','new_order']);
  const patch=",'"+JSON.stringify({...preferences,new_order:false})+"'";
  await center(patch);
  await assert.rejects(center(patch),/Reload/);
  await assert.rejects(center(",null,'00000000-0000-0000-0000-000000000006'"),/Device unavailable/);
  const device=",null,'00000000-0000-0000-0000-000000000003'";
  assert.equal((await center(device)).events[0].kind,'test');
  await assert.rejects(center(device),/Wait/);
  await assert.rejects(targets(),/permission denied/);
  await db.exec('reset role');
  assert.equal((await targets()).length,0);
  const [{ticket}]=await sql("select ticket from bell_events where kind='test'");
  const claim=async()=>(await sql("select bell_claim('"+ticket+"') result"))[0].result;
  assert.equal((await claim()).kind,'test');
  assert.equal(await claim(),null);
 }finally{await db.close();}
});

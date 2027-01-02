import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

test('bill feedback persists only for an authorized store counter bill',async t=>{
 const db=new PGlite();t.after(()=>db.close());
 await db.exec(`
 create role anon; create role authenticated; create schema auth; create schema nm_access;
 create function auth.uid() returns uuid language sql stable as
 $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 grant usage on schema auth,nm_access to authenticated;
 create function nm_access.is_admin(t bigint,c text) returns boolean language sql stable as
 $$select (t=1 and c='ONE' and auth.uid()='00000000-0000-0000-0000-000000000001') or (t=2 and c='TWO' and auth.uid()='00000000-0000-0000-0000-000000000002')$$;
 create table public.orders (id bigint primary key, tenant_id bigint,company_code text,order_type text,cashier_admin_user_id bigint);
 grant select on public.orders to authenticated;
 insert into public.orders values (1,1,'ONE','pos_counter',5),(2,2,'TWO','pos_counter',7),(3,1,'ONE','online',5),(4,1,'ONE','pos_counter',null);
 `);
 await db.exec(await readFile(new URL('./pos-bill-feedback.sql',import.meta.url),'utf8'));
 const user=async n=>db.exec(`reset role;set role authenticated;set request.jwt.claim.sub='00000000-0000-0000-0000-00000000000${n}'`);
 const add=(id,rating=5,comment='Service feedback')=>db.query("insert into pos_bill_feedback(order_id,tenant_id,company_code,rating,comment) values ($1,1,'ONE',$2,$3)",[id,rating,comment]);
 await user(1);
 for(const id of [2,3,4,9])await assert.rejects(add(id));
 await assert.rejects(add(1,6));await assert.rejects(add(1,4,'a'.repeat(501)));
 await add(1);
 assert.deepEqual((await db.query('select order_id,rating,comment from pos_bill_feedback')).rows,[{order_id:1,rating:5,comment:'Service feedback'}]);
 await assert.rejects(add(1));await assert.rejects(db.query('delete from pos_bill_feedback'));
 await user(2);
 assert.equal((await db.query('select * from pos_bill_feedback')).rows.length,0);
 await user(3);await assert.rejects(add(1));
 assert.equal((await db.query('select * from pos_bill_feedback')).rows.length,0);
 await db.exec('reset role;set role anon');
 await assert.rejects(db.query('select * from pos_bill_feedback'));
});

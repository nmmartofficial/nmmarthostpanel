import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
const sql=readFileSync(new URL('./digital-bill-sharing.sql', import.meta.url),'utf8');
test('saved counter bill sharing is scoped, minimized, expiring, revocable, and denied after returns',async t=>{
 const db=new PGlite(); t.after(()=>db.close());
 await db.exec(`
   create role anon; create role authenticated; create schema auth; create schema nm_settlement;
   create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('auth.fake_uid',true),'')::uuid $$;
   create table public.orders(id bigint primary key,tenant_id bigint,company_code text,order_type text,
     cashier_admin_user_id bigint,payment_status text,order_status text,is_deleted boolean,total_amount numeric);
   create table public.companies(id bigint,company_code text,is_active boolean,status text);
   insert into public.companies values(1,'NM',true,'active');
   create table public.pos_returns(order_id bigint,status text);
   insert into public.orders values
     (1,1,'NM','pos_counter',123,'paid','delivered',false,52),
     (2,1,'NM','pos_counter',234,'paid','delivered',false,52),
     (3,2,'OTHER','pos_counter',234,'paid','delivered',false,52),
     (4,1,'NM','pos_counter',123,'paid','delivered',false,52),
     (5,1,'NM','pos_counter',123,'paid','cancelled',false,52);
   create function nm_settlement.pos_bill_reader(bigint,text) returns bigint language plpgsql as $$
    begin if auth.uid() is null or $1<>1 or $2<>'NM' then raise exception 'not scoped'; end if; return 123; end $$;
   create function public.pos_saved_bill_invoice(p_tenant_id bigint,p_company_code text,p_order_id bigint) returns jsonb language sql as $$
     select jsonb_build_object('id',p_order_id::text,'order_number','NM1','total_amount',52,'payment_status','paid',
      'customer_name','PRIVATE NAME','user_mobile','9999999999','delivery_address','SECRET HOUSE',
      'items',case when p_order_id=4 then '[]'::jsonb else '[{"product_name":"KitKat","quantity":1,"rate":52,"total":52,"purchase_rate":12}]'::jsonb end)
   $$;
 `);
 await db.exec(sql);
 const auth=async (role='authenticated')=>{
   await db.exec('reset role');
   await db.query('select set_config(\'auth.fake_uid\',$1,false)',[role==='anon'?'':'11111111-1111-4111-8111-111111111111']);
   await db.exec('set role '+role);
 };
 const run=async(q,p)=>(await db.query(q,p)).rows[0]?.v;
 const admin=(id,action,tenant=1,company='NM',token=null)=>run('select public.admin_digital_bill_link($1,$2,$3,$4,$5) v',[tenant,company,id,action,token]);
 const read=token=>run('select public.read_digital_bill($1) v',[token]);
 await auth();
 await assert.rejects(admin(2,'issue'),/NOT_AVAILABLE/);
 await assert.rejects(admin(3,'issue',2,'OTHER'),/not scoped/);
 await assert.rejects(admin(4,'issue'),/INCOMPLETE/);
 await assert.rejects(admin(5,'issue'),/NOT_AVAILABLE/);
 const first=await admin(1,'issue');
 assert.match(first.token,/^[0-9a-f]{64}$/);
 const metadata=await run("select public.admin_digital_bill_status(1,'NM',array[1,2,3,5]::bigint[]) v");
 assert.deepEqual(metadata.map(r=>r.id).sort(),['1','5']);
 assert.equal(metadata.find(r=>r.id==='5').eligible,false);
 assert.ok(!JSON.stringify(metadata).includes(first.token));
 await assert.rejects(run('select invoice v from nm_settlement.digital_bill_links where order_id=1'),{code:'42501'});
 assert.equal((await admin(1,'mark',1,'NM',first.token)).status,'initiated');
 await auth('anon');
 await assert.rejects(admin(1,'issue'),{code:'42501'});
 await assert.rejects(run("select public.admin_digital_bill_status(1,'NM',array[1]::bigint[]) v"),{code:'42501'});
 const publicBill=await read(first.token);
 assert.equal(publicBill.items[0].name,'KitKat');
 for(const secret of ['PRIVATE NAME','9999999999','SECRET HOUSE','purchase_rate'])assert.ok(!JSON.stringify(publicBill).includes(secret));
 assert.equal(await read('NM1'),null);
 assert.equal(await read('a'.repeat(64)),null);
 await auth();
 const second=await admin(1,'issue');
 assert.notEqual(first.token,second.token);
 await assert.rejects(admin(1,'mark',1,'NM',first.token),/NOT_AVAILABLE/);
 assert.equal(await read(first.token),null);
 await admin(1,'revoke');
 assert.equal(await read(second.token),null);
 const third=await admin(1,'issue');
 await db.exec("reset role; update nm_settlement.digital_bill_links set expires_at=now()-interval '1 second' where order_id=1");
 assert.equal(await read(third.token),null);
 await auth();
 const fourth=await admin(1,'issue');
 await db.exec("reset role; insert into public.pos_returns values (1,'accepted')");
 await auth('anon');
 assert.equal(await read(fourth.token),null);
});

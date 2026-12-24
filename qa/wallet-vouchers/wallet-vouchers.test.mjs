import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';

const sql=readFileSync(new URL('./wallet-vouchers.sql',import.meta.url),'utf8');
const legacy=readFileSync(new URL('../../supabase/legacy-sql/20261005__secure_login_wallet_customers.sql',import.meta.url),'utf8')
  .match(/CREATE OR REPLACE FUNCTION public\.admin_adjust_wallet_atomic\([\s\S]*?\$function\$;/)[0];
const actor='11111111-1111-4111-8111-111111111111';
const outsider='22222222-2222-4222-8222-222222222222';
const staff='33333333-3333-4333-8333-333333333333';
const ids=Array.from({length:12},(_,i)=>'44444444-4444-4444-8444-'+String(i+1).padStart(12,'0'));
const line=(user_id,amount,remarks='')=>({user_id:String(user_id),amount,remarks});
const payload=(lines,changes={})=>({type:'Receipt',date:'2024-04-15',account:'Cash',lines,...changes});

test('voucher posting, receipt, rollback, authorization, history and recovery',async t=>{
  const db=new PGlite();
  t.after(()=>db.close());
  await db.exec(`
    create role anon; create role authenticated;
    create schema auth; create schema nm_settlement;
    create function auth.uid() returns uuid language sql stable
      as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    create table public.companies(id bigint primary key,company_code text,name text,is_active boolean,status text);
    create table public.admin_users(auth_user_id uuid,tenant_id bigint,company_code text,is_active boolean,status text,role text);
    create table public.users(id bigint primary key,tenant_id bigint,company_code text,is_active boolean,name text);
    create table public.wallet_master(id bigint generated always as identity primary key,user_id bigint,customer_id bigint,balance numeric(14,2),is_active boolean,tenant_id bigint,company_code varchar(16),created_at timestamptz,updated_at timestamptz);
    create table public.wallet_transactions(id bigint generated always as identity primary key,wallet_id bigint,user_id bigint,amount numeric(14,2),type text,reason varchar(30),reference_id bigint,opening_balance numeric(14,2),closing_balance numeric(14,2),created_at timestamptz,updated_at timestamptz,tenant_id bigint,company_code varchar(16));
    insert into public.companies values(1,'NMM001','Fixture store',true,'active'),(2,'OTHER','Other store',true,'active');
    insert into public.admin_users values('${actor}',1,'NMM001',true,'active','super_admin'),('${outsider}',2,'OTHER',true,'active','super_admin'),('${staff}',1,'NMM001',true,'active','admin');
    insert into public.users values(101,1,'NMM001',true,'Fixture A'),(102,1,'NMM001',true,'Fixture B'),(201,2,'OTHER',true,'Other');
  `);
  await db.exec(legacy);
  await db.exec(sql);
  const auth=async(id=actor,role='authenticated')=>{
    await db.exec('RESET ROLE');
    await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);
    await db.exec('SET ROLE '+role);
  };
  const rpc=async(id,action,data=null)=>(await db.query(
    'select public.admin_wallet_voucher(1,\'NMM001\',$1::uuid,$2,$3::jsonb) as result',
    [id,action,data&&JSON.stringify(data)])).rows[0].result;
  const ledger=async()=>{await db.exec('RESET ROLE');return (await db.query('select user_id,balance from public.wallet_master order by user_id')).rows;};
  await auth();
  const initial=payload([line(102,'4.22','long remark remains on the voucher, not truncated'),line(101,'20.01')]);
  const a=await rpc(ids[0],'save',initial);
  assert.equal(a.status,'saved');
  assert.equal(a.receipt.total,24.23);
  assert.match(a.receipt.number,/^WV-\d+$/);
  assert.equal(a.receipt.lines[0].name,'Fixture B');
  assert.deepEqual(await rpc(ids[0],'save',initial),a);
  assert.deepEqual(await rpc(ids[0],'close'),a);
  assert.equal((await rpc(ids[0],'save',payload([line(101,'99')]))).status,'mismatch');
  assert.deepEqual(await ledger(),[{user_id:101,balance:'20.01'},{user_id:102,balance:'4.22'}]);

  await auth();
  assert.equal((await rpc(ids[1],'save',payload([line(101,'1'),line(102,'10')],{type:'Payment'}))).status,'rejected');
  assert.equal((await rpc(ids[1],'check')).status,'not_found');
  assert.deepEqual(await ledger(),[{user_id:101,balance:'20.01'},{user_id:102,balance:'4.22'}]);
  assert.equal((await db.query('select count(*)::int AS n from public.wallet_transactions')).rows[0].n,2);
  await auth();
  const payment=await rpc(ids[7],'save',payload([line(101,'1')],{type:'Payment',account:'Bank'}));
  assert.equal(payment.receipt.total,1);
  assert.equal(payment.receipt.type,'Payment');
  assert.deepEqual(await ledger(),[{user_id:101,balance:'19.01'},{user_id:102,balance:'4.22'}]);
  await auth();
  assert.equal((await rpc(ids[2],'save',payload([line(201,'1')]))).status,'rejected');
  assert.equal((await rpc(ids[3],'save',payload([line(101,'0.001')]))).status,'rejected');
  assert.equal((await rpc(ids[4],'save',payload([line(101,'1')],{type:'Journal'}))).status,'rejected');
  assert.equal((await rpc(ids[5],'close')).status,'closed');
  assert.equal((await rpc(ids[5],'save',initial)).status,'closed');
  assert.equal((await rpc(ids[6],'closed').catch(e=>({status:e.code}))).status,'22023');

  const history=(await db.query("select * from public.admin_wallet_voucher_history(1,'NMM001','2024-04-15','2024-04-15')")).rows;
  assert.deepEqual(history,[{admin_wallet_voucher_history:payment.receipt},{admin_wallet_voucher_history:a.receipt}]);
  const page=await db.query("select * from public.admin_wallet_voucher_history(1,'NMM001','2024-04-15','2024-04-15','2024-04-15',$1)",[payment.receipt.id]);
  assert.deepEqual(page.rows,[{admin_wallet_voucher_history:a.receipt}]);
  assert.equal((await db.query("select * from public.admin_wallet_voucher_history(1,'NMM001','2024-04-16','2024-04-17')")).rows.length,0);
  await assert.rejects(db.query('select * from nm_settlement.wallet_vouchers'),{code:'42501'});
  for(const denied of ['',outsider,staff]) {
    await auth(denied);
    await assert.rejects(rpc(ids[0],'check'),{code:'42501'});
    await assert.rejects(db.query("select * from public.admin_wallet_voucher_history(1,'NMM001','2024-04-15','2024-04-15')"),{code:'42501'});
  }
  await auth(actor,'anon');
  await assert.rejects(rpc(ids[0],'check'),{code:'42501'});
});

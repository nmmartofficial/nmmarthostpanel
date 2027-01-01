import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';

const root=process.env.ADMIN_PROJECT_ROOT || resolve(fileURLToPath(new URL('../..',import.meta.url)));
const require=createRequire(resolve(root,'package.json'));
const {PGlite}=await import(pathToFileURL(require.resolve('@electric-sql/pglite')).href);
const db=new PGlite(), read=p=>readFileSync(p.startsWith('qa/touch-sale-credit/')
  ? new URL(p.split('/').at(-1),import.meta.url) : resolve(root,p),'utf8');
const one=async(q,args=[]) => (await db.query(q,args)).rows[0];
const uid=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0');
const auth=n=>db.query("select set_config('fixture.uid',$1,false)",[uid(n)]);
const manage=(n,kind,amount,method=null,ref=null)=>one(
  "select public.pos_credit_manage(1,'NM',50,$1,$2,$3,$4,$5,'fixture') result",
  [uid(n),kind,amount,method,ref]);
const payload=n=>({transaction_id:'cr2_'+uid(n),order_header:{tenant_id:1,company_code:'NM',
  cashier_admin_user_id:11,user_id:50,order_type:'pos_counter',order_status:'delivered',
  total_amount:100,subtotal:100,total_gst:0,payment_method:'credit'},
  items:[{product_id:101,quantity:1,rate:100}],
  payment:{amount:0,received:0,change:0,method:'credit',tenders:{}}});
const checkout=p=>one('select public.pos_credit_checkout_once($1) id',[JSON.stringify(p)]);
try {
  const initial=read('qa/touch-sale-v2/checkout-v2-fixture.sql');
  await db.exec(initial.slice(0,initial.indexOf('insert into public.pos_cashier_shifts')));
  await db.exec("alter table public.pos_cashier_shifts alter column tenant_id type uuid using null::uuid; alter table public.pos_cashier_shifts alter column status set default 'open', alter column opened_at set default now()");
  await db.exec(read('qa/touch-sale-v2/checkout-v2-shift-baseline.sql'));
  await db.exec(read('qa/touch-sale-v2/checkout-v2-safe-triggers.sql'));
  await db.exec(read('qa/touch-sale-v2/touch-sale-checkout-and-shifts-v2.sql'));
  await db.exec(read('qa/touch-sale-credit/credit-ledger.sql'));
  const hash=(await one("select md5(replace(pg_get_functiondef('nm_settlement.place_pos_order_v2(jsonb)'::regprocedure),chr(13),'')) h")).h;
  await db.exec(read('qa/touch-sale-credit/credit-checkout.sql').replace('d008ebfcb7f0c23f35956bbde985a7c9',hash));
  await db.exec("insert into public.users(id,tenant_id,company_code,name,is_active) values(50,1,'NM','Fixture customer',true)");
  await auth(1);
  await one("select public.pos_cashier_shift_open(1,'NM',0,$1) result",[uid(101)]);
  const limit=await manage(201,'limit_set',150);
  assert.deepEqual(await manage(201,'limit_set',150),limit);
  await assert.rejects(manage(201,'limit_set',200),/CREDIT_REQUEST_MISMATCH/);
  const first=await checkout(payload(301));
  assert.deepEqual(await checkout(payload(301)),first);
  await assert.rejects(checkout(payload(302)),/CREDIT_LIMIT_EXCEEDED/);
  assert.equal((await one("select count(*)::int n from public.orders")).n,1);
  assert.equal((await one("select count(*)::int n from public.payment_transactions")).n,0);
  assert.equal((await one("select stock::int n from public.products where id=101")).n,3);
  await assert.rejects(manage(202,'repayment',101,'cash'),/CREDIT_PAYMENT_EXCEEDS_BALANCE/);
  await assert.rejects(manage(203,'limit_set',99),/CREDIT_LIMIT_BELOW_BALANCE/);
  const repayment=await manage(204,'repayment',50,'cash');
  assert.deepEqual(await manage(204,'repayment',50,'cash'),repayment);
  await checkout(payload(302));
  assert.equal((await one("select outstanding::int n from nm_credit.accounts where customer_id=50")).n,150);
  await assert.rejects(one("select public.pos_credit_accounts(2,'OTHER')"),/POS_RETRY_NOT_AUTHORIZED/);
  await auth(2);
  await assert.rejects(one("select public.pos_credit_accounts(1,'NM')"),/CREDIT_NOT_AUTHORIZED/);
  assert.equal((await one("select has_function_privilege('authenticated','nm_credit.post_sale(bigint,text,bigint)','EXECUTE') allowed")).allowed,false);
  console.log('Credit ledger, checkout replay, limit, repayment, rollback and isolation checks passed.');
} catch(error) {
  console.error(error.message,error.where || '');
  process.exitCode=1;
} finally { await db.close(); }

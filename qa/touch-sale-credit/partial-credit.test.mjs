import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';

const root=process.env.ADMIN_PROJECT_ROOT || resolve(fileURLToPath(new URL('../..',import.meta.url)));
const require=createRequire(resolve(root,'package.json'));
const {PGlite}=await import(pathToFileURL(require.resolve('@electric-sql/pglite')).href);
const db=new PGlite(), read=p=>readFileSync(['qa/touch-sale-credit/partial-credit.sql','qa/touch-sale-credit/payment-references.sql','qa/touch-sale-credit/sale-line-snapshots.sql'].includes(p)
  ? new URL(p.split('/').at(-1),import.meta.url) : resolve(root,p),'utf8');
const one=async(q,args=[]) => (await db.query(q,args)).rows[0];
const uid=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0');
const auth=n=>db.query("select set_config('fixture.uid',$1,false)",[uid(n)]);
const manage=(n,kind,amount,method=null,ref=null)=>one(
  "select public.pos_credit_manage(1,'NM',50,$1,$2,$3,$4,$5,'fixture') result",
  [uid(n),kind,amount,method,ref]);
const payload=n=>({transaction_id:'tx2_'+uid(n),order_header:{tenant_id:1,company_code:'NM',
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
  const privateHash=(await one("select md5(pg_get_functiondef('nm_settlement.place_pos_order_v2(jsonb)'::regprocedure)) h")).h;
  const normalizedHash=(await one("select md5(replace(pg_get_functiondef('nm_settlement.place_pos_order_v2(jsonb)'::regprocedure),chr(13),'')) h")).h;
  const wrapperHash=(await one("select md5(pg_get_functiondef('public.pos_checkout_once(jsonb)'::regprocedure)) h")).h;
  await db.exec(read('qa/touch-sale-bill-view/saved-pos-bills.sql')
    .replace('f04623b86b4c634624866f00e174b9a5',privateHash)
    .replace('5cc9fb695d3db4cb3dc6abdd80c169a2',wrapperHash));
  await db.exec('alter table public.orders add column if not exists pos_seller_gstin text, add column if not exists pos_supply_state text');
  await db.exec(read('qa/touch-sale-credit/credit-ledger.sql'));
  await db.exec(read('qa/touch-sale-credit/credit-checkout.sql').replace('d008ebfcb7f0c23f35956bbde985a7c9',normalizedHash));
  await db.exec("insert into public.users(id,tenant_id,company_code,name,is_active) values(50,1,'NM','Fixture customer',true)");
  await auth(1);
  await one("select public.pos_cashier_shift_open(1,'NM',0,$1) result",[uid(101)]);
  const limit=await manage(201,'limit_set',150);
  assert.deepEqual(await manage(201,'limit_set',150),limit);
  await assert.rejects(manage(201,'limit_set',200),/CREDIT_REQUEST_MISMATCH/);
  const first=await checkout(payload(301));
  assert.deepEqual(await checkout(payload(301)),first);
  const invoice=await one("select public.pos_saved_bill_invoice(1,'NM',$1) bill",[first.id]);
  assert.equal(invoice.bill.payment_status,'credit');
  assert.equal(Number(invoice.bill.total_amount),100);
  assert.deepEqual((await one("select public.pos_checkout_status(1,'NM',$1) state",['tx2_'+uid(301)])).state,
    {status:'saved',order_id:String(first.id)});
  assert.deepEqual((await one("select public.pos_checkout_abandon(1,'NM',$1) state",['tx2_'+uid(301)])).state,
    {status:'saved',order_id:String(first.id)});
  await one("select public.pos_checkout_abandon(1,'NM',$1) state",['tx2_'+uid(303)]);
  await assert.rejects(checkout(payload(303)),/CREDIT_REQUEST_MISMATCH/);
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
  const creditHash=(await one("select md5(replace(pg_get_functiondef('nm_settlement.place_pos_order_v2(jsonb)'::regprocedure),chr(13),'')) h")).h;
  await db.exec(read('qa/touch-sale-credit/partial-credit.sql').replace('691e2b7a70a9d2d6e562db3d84732d78',creditHash));
  await manage(205,'limit_set',400);
  const partial=payload(304);
  partial.payment={amount:40,received:50,change:10,method:'credit',settlement_method:'cash',tenders:{cash:40,upi:0,card:0}};
  const submitPartial=p=>one('select public.pos_credit_partial_checkout_once($1) id',[JSON.stringify(p)]);
  const partialBill=await submitPartial(partial);
  assert.deepEqual(await submitPartial(partial),partialBill);
  assert.equal((await one("select outstanding::int n from nm_credit.accounts where customer_id=50")).n,210);
  assert.equal((await one("select amount::int n from public.payment_transactions where order_id=$1",[partialBill.id])).n,40);
  assert.deepEqual((await one("select public.pos_checkout_status(1,'NM',$1) state",['tx2_'+uid(304)])).state,
    {status:'saved',order_id:String(partialBill.id)});
  const invalid=payload(305);
  invalid.payment={...partial.payment,amount:41};
  await assert.rejects(submitPartial(invalid),/CREDIT_INVALID_CHECKOUT/);
  await db.exec(read('qa/touch-sale-credit/payment-references.sql'));
  const digital=payload(306);
  digital.payment={amount:40,received:40,change:0,method:'credit',settlement_method:'upi',
    tenders:{cash:0,upi:40,card:0},references:{upi:'UTR-FIXTURE-1'}};
  const withRefs=p=>one('select public.pos_checkout_with_references_once($1) id',[JSON.stringify(p)]);
  const digitalBill=await withRefs(digital);
  assert.deepEqual(await withRefs(digital),digitalBill);
  assert.deepEqual((await one("select public.pos_checkout_references(1,'NM',$1) refs",[digitalBill.id])).refs,
    {upi:'UTR-FIXTURE-1'});
  const noRef=payload(307);noRef.payment={...digital.payment,references:{}};
  await assert.rejects(withRefs(noRef),/POS_REFERENCE_INVALID/);
  await db.exec(read('qa/touch-sale-credit/sale-line-snapshots.sql'));
  await db.exec('update public.products set purchase_rate=42,brand_id=7,category_id=8,stock=20 where id=101');
  const snapshotBill=await checkout(payload(308));
  const snapshot=await one("select public.pos_sale_line_snapshots(1,'NM',$1) rows",[snapshotBill.id]);
  assert.equal(snapshot.rows.length,1);
  assert.equal(Number(snapshot.rows[0].recorded_purchase_rate),42);
  assert.equal(snapshot.rows[0].cost_basis_verified,false);
  await db.exec('update public.products set purchase_rate=99,brand_id=9 where id=101');
  assert.deepEqual((await one("select public.pos_sale_line_snapshots(1,'NM',$1) rows",[snapshotBill.id])).rows,snapshot.rows);
  assert.deepEqual((await one("select public.pos_sale_line_snapshots(1,'NM',$1) rows",[digitalBill.id])).rows,[]);
  await db.exec(`create table public.combo_offers(id bigint primary key,tenant_id bigint,company_code text,
    items jsonb,combo_price numeric,is_active boolean,starts_at timestamptz,ends_at timestamptz);
    insert into public.combo_offers values(9,1,'NM','[{"product_id":101,"quantity":1},{"product_id":103,"quantity":1}]',120,true,null,null)`);
  const comboHash=(await one("select md5(replace(pg_get_functiondef('nm_settlement.place_pos_order_v2(jsonb)'::regprocedure),chr(13),'')) h")).h;
  await db.exec(read('qa/touch-sale-promotions/combo-checkout.sql').replace('780f2ef6f1bfe1390eaf87d3c5f64236',comboHash));
  const candidates=await one("select nm_settlement.pos_combo_candidates(1,'NM',$1) v",[
    JSON.stringify([{product_id:101,quantity:2,gross:200},{product_id:103,quantity:1,gross:50}])]);
  assert.equal(candidates.v[0].discount_amount,30);
  assert.deepEqual((await one("select nm_settlement.pos_combo_candidates(2,'OTHER',$1) v",['[]'])).v,[]);
  const compatHash=(await one("select md5(replace(pg_get_functiondef('nm_settlement.place_pos_order_v2(jsonb)'::regprocedure),chr(13),'')) h")).h;
  await db.exec(read('qa/touch-sale-promotions/legacy-client-compat.sql').replace('d58771258f2d8621186707b0771bd83c',compatHash));
  await db.exec(`alter table nm_settlement.receipts add column if not exists return_credit numeric not null default 0;
    create table public.wallet_master(id bigint generated by default as identity primary key,tenant_id bigint,
      company_code text,user_id bigint,balance numeric,wallet_type text,is_active boolean,updated_at timestamptz);
    create table public.wallet_transactions(id bigint generated by default as identity primary key,tenant_id bigint,
      company_code text,wallet_id bigint,user_id bigint,amount numeric,type text,reason text,reference_id bigint,
      reference_number text,opening_balance numeric,closing_balance numeric,narration text,status text,entry_type text,
      currency text,reference_type text);
    insert into public.wallet_master(tenant_id,company_code,user_id,balance,wallet_type,is_active)
      values(1,'NM',50,150,'prepaid',true)`);
  await db.exec(read('qa/touch-sale-promotions/wallet-checkout.sql'));
  const wallet=payload(309);
  wallet.order_header.payment_method='wallet';
  wallet.payment={method:'wallet',amount:100,received:100,change:0,tenders:{cash:0,upi:0,card:0,wallet:100}};
  const walletSubmit=p=>one('select public.pos_wallet_checkout_once($1) id',[JSON.stringify(p)]);
  const walletBill=await walletSubmit(wallet);
  assert.deepEqual(await walletSubmit(wallet),walletBill);
  assert.equal(Number((await one('select balance v from public.wallet_master where user_id=50')).v),50);
  assert.equal((await one('select count(*)::int n from public.wallet_transactions')).n,1);
  const insufficient={...wallet,transaction_id:'tx2_'+uid(310)};
  await assert.rejects(walletSubmit(insufficient),/POS_WALLET_INSUFFICIENT/);
  assert.equal(Number((await one('select balance v from public.wallet_master where user_id=50')).v),50);
  await assert.rejects(one("select public.pos_credit_accounts(2,'OTHER')"),/POS_RETRY_NOT_AUTHORIZED/);
  await auth(2);
  await assert.rejects(one("select public.pos_credit_accounts(1,'NM')"),/CREDIT_NOT_AUTHORIZED/);
  assert.equal((await one("select has_function_privilege('authenticated','nm_credit.post_sale(bigint,text,bigint)','EXECUTE') allowed")).allowed,false);
  console.log('Credit ledger, checkout replay, limit, repayment, rollback and isolation checks passed.');
} catch(error) {
  console.error(error.message,error.where || '');
  process.exitCode=1;
} finally { await db.close(); }

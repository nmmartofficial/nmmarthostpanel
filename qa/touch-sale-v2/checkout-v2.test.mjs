import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import assert from 'node:assert/strict';
import {confirmedShiftOperation, markPendingShiftClose, readPendingShiftClose, clearPendingShiftClose, shiftCloseTarget} from '../../src/utils/pos/cashierShiftRecovery.js';
import {reserveRequest} from '../../src/utils/pos/retryJournal.js';
const db=new PGlite(), file=name=>readFileSync(new URL(name,import.meta.url),'utf8');
const one=async (q,args=[]) => (await db.query(q,args)).rows[0];
const a1='00000000-0000-0000-0000-000000000001',a2='00000000-0000-0000-0000-000000000002',a3='00000000-0000-0000-0000-000000000003';
const auth=uid=>db.query("select set_config('fixture.uid',$1,false)",[uid]);
const key=n=>'tx2_00000000-0000-0000-0000-'+String(n).padStart(12,'0');
const submit=p=>one('select public.pos_checkout_once($1) as id',[JSON.stringify(p)]);
const status=(n,tenant=1,company='NM')=>one('select public.pos_checkout_status($1,$2,$3) as state',[tenant,company,key(n)]);
const abandon=n=>one('select public.pos_checkout_abandon(1,$1,$2) as state',['NM',key(n)]);
const p=(n,quantity=2,rate=100,up=100,cash=100,options={})=>({
 transaction_id:key(n),order_header:{tenant_id:1,company_code:'NM',cashier_admin_user_id:11,order_type:'pos_counter',order_status:'delivered',total_amount:quantity*rate,subtotal:quantity*rate,total_gst:0,payment_method:up&&cash?'mixed':up?'upi':'cash',...options.header},
 items:[{product_id:101,quantity,rate,...options.line}],payment:{received:cash+up+20,amount:quantity*rate,change:20,method:up&&cash?'mixed':up?'upi':'cash',tenders:{cash,card:0,upi:up}}});
const totals=()=>one("select (select count(*)::int from orders) orders,(select count(*)::int from order_items) lines,(select count(*)::int from inventory_logs) logs,(select count(*)::int from payment_transactions) payments,(select count(*)::int from nm_settlement.receipts where order_id is not null) receipts,(select stock::int from products where id=101) stock,(select opstock::int from products where id=101) opening_stock");
try{
 const initial=file('checkout-v2-fixture.sql');
 await db.exec(initial.slice(0,initial.indexOf('insert into public.pos_cashier_shifts')));
 await db.exec("alter table public.pos_cashier_shifts alter column tenant_id type uuid using null::uuid; alter table public.pos_cashier_shifts alter column status set default 'open', alter column opened_at set default now();");
 await db.exec(file('checkout-v2-shift-baseline.sql'));
 await db.exec(file('checkout-v2-safe-triggers.sql'));
 await db.exec(file('touch-sale-checkout-and-shifts-v2.sql'));
 assert.equal((await one("select public.place_order_atomic('{}'::jsonb) id")).id,777);
 assert.deepEqual((await one("select has_function_privilege('anon','public.pos_checkout_once(jsonb)','EXECUTE') a,has_function_privilege('authenticated','public.pos_checkout_once(jsonb)','EXECUTE') b,has_function_privilege('authenticated','nm_settlement.place_pos_order_v2(jsonb)','EXECUTE') c")),{a:false,b:true,c:false});
 await auth(a1);
 const opening=(await one("select public.pos_cashier_shift_open(1,'NM',500,'00000000-0000-0000-0000-000000000101') result")).result;
 assert.equal(opening.status,'open');
 const oneBill=p(1);
 const saved=await submit(oneBill); assert.deepEqual(await submit(oneBill),saved);
 assert.deepEqual((await status(1)).state,{status:'saved',order_id:String(saved.id)});
 assert.deepEqual(await totals(),{orders:1,lines:1,logs:1,payments:1,receipts:1,stock:2,opening_stock:20});
 assert.deepEqual(await one("select old_stock::int old_stock,new_stock::int new_stock,change_qty::int qty,change_type from inventory_logs"),{old_stock:4,new_stock:2,qty:-2,change_type:'sale'});
 assert.deepEqual(await one("select method,amount::int amount,transaction_id from payment_transactions"),{method:'mixed',amount:200,transaction_id:key(1)});
 assert.deepEqual(await one("select old_stock::int old_stock,new_stock::int new_stock from product_stock_logs"),{old_stock:4,new_stock:2});
 assert.equal((await one("select order_number from orders")).order_number,'NM001');
 const cashier={tenant_id:1,company_code:'NM',id:11};
 const scope=JSON.stringify([1,'NM',11]), storeMap=new Map();
 const storage={getItem:k=>storeMap.get(k)??null,setItem:(k,v)=>storeMap.set(k,v),removeItem:k=>storeMap.delete(k)};
 const movementSQL="select public.pos_cashier_shift_record_movement($1,$2,$3,'Drawer audit',$4,'NM',1) result";
 const recorded=async (type,amount,key)=> (await one(movementSQL,[opening.id,type,amount,key])).result;
 const cashIn='00000000-0000-0000-0000-000000000110';
 assert.equal(confirmedShiftOperation('pos_cashier_shift_record_movement',
   {p_shift_id:opening.id,p_movement_type:'cash_in',p_amount:25.50},await recorded('cash_in',25.50,cashIn)),true);
 assert.equal((await recorded('cash_in',25.50,cashIn)).replayed,true);
 await recorded('cash_out',10.25,'00000000-0000-0000-0000-000000000111');
 await assert.rejects(recorded('cash_out',616,'00000000-0000-0000-0000-000000000112'));
 assert.equal((await one("select count(*)::int n from public.pos_cashier_shift_movements")).n,2);
 const closeRPC='pos_cashier_shift_close', originalClose='00000000-0000-0000-0000-000000000102';
 const args={p_shift_id:opening.id,p_counted_cash:614.75,p_company_code:'NM',p_tenant_id:1};
 const closeSQL="select public.pos_cashier_shift_close($1,$2,$3,'NM',1) result";
 const journal=await reserveRequest(cashier,'shift.'+closeRPC,args,originalClose,storage);
 markPendingShiftClose(scope,opening.id,storage);
 await one(closeSQL,[opening.id,args.p_counted_cash,journal.key]); // commit occurred, response was lost
 assert.equal((await one("select public.pos_cashier_shift_current(1,'NM') result")).result,null);
 const recovered={...args,p_shift_id:shiftCloseTarget(readPendingShiftClose(scope,storage))};
 const changed=await reserveRequest(cashier,'shift.'+closeRPC,{...recovered,p_counted_cash:615},crypto.randomUUID(),storage);
 assert.equal(changed.changed,true);
 const retry=await reserveRequest(cashier,'shift.'+closeRPC,recovered,crypto.randomUUID(),storage);
 assert.equal(retry.changed,false);
 assert.equal(retry.key,originalClose);
 const close=(await one(closeSQL,[recovered.p_shift_id,recovered.p_counted_cash,retry.key])).result;
 assert.equal(close.expected_cash,615.25); // opening 500 + split cash 100 + in 25.50 - out 10.25
 assert.equal(close.variance,-0.50);
 assert.equal(close.replayed,true);
 assert.equal(confirmedShiftOperation(closeRPC,recovered,close),true);
 retry.finish();
 clearPendingShiftClose(scope,opening.id,storage);
 assert.equal(readPendingShiftClose(scope,storage),null);
 assert.deepEqual(await submit(oneBill),saved);
 assert.deepEqual((await abandon(1)).state,{status:'saved',order_id:String(saved.id)});
 await assert.rejects(submit(p(1,1,100,0,100)),/POS_RETRY_REQUEST_MISMATCH/);
 await assert.rejects(submit(p(4,1,100,0,100)));
 assert.deepEqual((await status(4)).state,{status:'unknown'});
 await auth(a2);
 await assert.rejects(one(closeSQL,[opening.id,args.p_counted_cash,originalClose]),/POS_SHIFT_NOT_FOUND_IN_STORE/);
 assert.deepEqual((await status(1)).state,{status:'unknown'});
 await assert.rejects(abandon(1),/POS_RETRY_REQUEST_MISMATCH/);
 await assert.rejects(submit(oneBill),/POS_RETRY_NOT_AUTHORIZED/);
 await assert.rejects(status(1,2,'Other'),/POS_RETRY_NOT_AUTHORIZED/);
 await auth(a1);
 await one("select public.pos_cashier_shift_open(1,'NM',0,'00000000-0000-0000-0000-000000000103') result");
 await assert.rejects(submit(p(5,3,100,0,300)),/INSUFFICIENT_STOCK/);
 await assert.rejects(submit(p(5,1,90,0,90)),/POS_PRICE_OVERRIDE_APPROVAL_REQUIRED/);
 assert.deepEqual((await status(5)).state,{status:'unknown'});
 assert.deepEqual((await abandon(5)).state,{status:'abandoned'});
 assert.deepEqual((await status(5)).state,{status:'abandoned'});
 await assert.rejects(submit(p(5,1,100,0,100)),/POS_RETRY_ABANDONED/);
 await assert.rejects(submit(p(6,1,100,0,100,{line:{product_id:102}})),/POS_PRODUCT_NOT_FOUND_IN_STORE/);
 await db.exec("create function fixture_abort_payment() returns trigger language plpgsql as $$begin raise exception 'fixture payment write failure'; end$$; create trigger fixture_abort before insert on payment_transactions for each row execute function fixture_abort_payment();");
 await assert.rejects(submit(p(6,1,100,0,100)),/fixture payment write failure/);
 assert.deepEqual(await totals(),{orders:1,lines:1,logs:1,payments:1,receipts:1,stock:2,opening_stock:20});
 assert.deepEqual((await status(6)).state,{status:'unknown'});
 assert.equal((await one("select count(*)::int count from product_stock_logs")).count,1);
 await db.exec("drop trigger fixture_abort on payment_transactions");
 const approve=(await one("select public.authorize_pos_override_v2('price_override',101,100,90,1,'NM','fixture discount',null) approval")).approval;
 await submit(p(6,1,90,0,90,{line:{override_approval_id:approve}}));
 assert.equal((await one("select status from nm_settlement.pos_override_approvals where id=$1",[approve])).status,'consumed');
 await assert.rejects(submit(p(7,1,90,0,90,{line:{override_approval_id:approve}})),/POS_PRICE_OVERRIDE_APPROVAL_REQUIRED/);
 assert.deepEqual(await totals(),{orders:2,lines:2,logs:2,payments:2,receipts:2,stock:1,opening_stock:20});
 assert.equal((await one("select count(*)::int count from product_stock_logs")).count,2);
 await auth(a3); assert.deepEqual((await status(1,2,'Other')).state,{status:'unknown'});
 if (process.argv.includes('--with-negative-stock')) {
  await auth(a1);
  await db.exec(`alter table public.products drop constraint products_stock_check, add constraint chk_stock_nonneg check(stock>=0);
  create or replace function public.block_invalid_products() returns trigger language plpgsql set search_path to '' as $$
   begin if nullif(btrim(new.hsn_code),'') is null or btrim(new.hsn_code)='0'
     or new.stock is null or new.stock<0 or new.gst is null then return null; end if; return new; end
  $$;
  drop trigger if exists trg_block_invalid_products on public.products;
  create trigger trg_block_invalid_products before insert or update on public.products
    for each row execute function public.block_invalid_products();`);
  await db.exec(`create schema if not exists nm_access;
  create function nm_access.is_admin(bigint,text) returns boolean language sql stable as
  $$select $1=1 and $2='NM' and auth.uid()='00000000-0000-0000-0000-000000000001'::uuid$$;
  grant usage on schema auth,nm_access to authenticated;
  grant select on public.orders,public.order_items to authenticated;
  alter table public.order_items enable row level security;`);
  const fixtureHash = (await one("select md5(pg_get_functiondef('nm_settlement.place_pos_order_v2(jsonb)'::regprocedure)) hash")).hash;
  const fixtureOwner = (await one("select current_user owner")).owner;
  const migration=file('../touch-sale-stock/pos-negative-stock.sql')
    .replaceAll('NMM001','NM').replace('656b5cd7bb5ab43703ae8a7b4f9c8aad',fixtureHash)
    .replace("current_user = 'postgres'", "current_user = '"+fixtureOwner+"'");
  await db.exec("begin;"+migration+"commit;");
  await db.exec("update public.products set stock=0 where id=101");
  const negative=p(20,3,100,0,300);
  const savedNegative=await submit(negative);
  assert.deepEqual(await submit(negative),savedNegative);
  assert.equal((await totals()).stock,-3);
  await db.exec('set role authenticated');
  assert.equal((await one('select count(*)::int n from public.order_items where order_id=$1',[savedNegative.id])).n,1);
  await auth(a2);
  assert.equal((await one('select count(*)::int n from public.order_items where order_id=$1',[savedNegative.id])).n,0);
  await db.exec('reset role');
  await auth(a1);
  assert.deepEqual(await one("select old_stock::int old,new_stock::int new,change_qty::int qty from inventory_logs where reference_id=$1",[savedNegative.id]),{old:0,new:-3,qty:-3});
  await assert.rejects(db.exec("update products set stock=-4 where id=101"),/Only Touch Sale/);
  await assert.rejects(db.exec("update products set stock=-1 where id=102"),/below zero/);
  assert.equal((await one("select stock::int stock from products where id=101")).stock,-3);
  await db.exec("update products set stock=stock+2 where id=101");
  assert.equal((await totals()).stock,-1);
  await submit(p(21,1,100,0,100));
  assert.equal((await totals()).stock,-2);
  await db.exec("create trigger fixture_abort before insert on payment_transactions for each row execute function fixture_abort_payment();");
  const before=await totals();
  await assert.rejects(submit(p(22,2,100,0,200)),/fixture payment write failure/);
  assert.deepEqual(await totals(),before);
  assert.equal((await one("select public.place_order_atomic('{}'::jsonb) id")).id,777);
  console.log('Negative stock QA: zero and negative sales, replay, log, partial restock, scope and atomic rollback passed.');
 }
 if (process.argv.includes('--with-order-number-contract')) {
  await auth(a1);
  await db.exec("drop trigger if exists fixture_abort on payment_transactions");
  await db.exec("alter table public.orders alter column order_number type varchar(30); alter trigger fixture_order_bill on public.orders rename to orders_assign_bill_number_before_insert; update public.products set stock=4 where id=101;");
  const attempt=p(30,1,100,0,100);
  const before=await totals();
  await assert.rejects(submit(attempt),e=>e.code==='22001' && e.message.includes('character varying(30)'));
  assert.deepEqual(await totals(),before);
  assert.equal((await status(30)).state.status,'unknown');
  const hash=(await one("select md5(pg_get_functiondef('nm_settlement.place_pos_order_v2(jsonb)'::regprocedure)) hash")).hash;
  await db.exec("begin;"+file('../touch-sale-stock/pos-order-number-contract.sql')
    .replace('a6ab83a8100d7de36dc7c6d4c900708f',hash)+"commit;");
  const saved=await submit(attempt);
  assert.deepEqual(await submit(attempt),saved);
  assert.equal((await status(30)).state.status,'saved');
  assert.match((await one('select order_number from public.orders where id=$1',[saved.id])).order_number,/^NM[0-9]{3}$/);
  const after=await totals();
  for(const k of ['orders','lines','logs','payments','receipts']) assert.equal(after[k],before[k]+1);
  assert.equal(after.stock,3);
  console.log('Reproduced production varchar(30) error; retrying the same bill after the patch saved exactly one bill/payment and reduced stock once.');
 }
 if(process.argv.includes('--with-counter-ticker')){
  await db.exec(file('../touch-sale-counter/last-pos-bill.sql'));
  await auth(a1);
  const last=(await one("select public.pos_last_counter_bill(1,'NM') r")).r;
  assert.equal(last.order_number,(await one('select order_number from orders order by id desc limit 1')).order_number);
  const key=(await one('select transaction_id from orders order by id desc limit 1')).transaction_id;
  const split=await one('select cash::float8 cash,upi::float8 upi from nm_settlement.receipts where request_id=$1',[key]);
  assert.equal(last.cash,split.cash); assert.equal(last.upi,split.upi);
  await assert.rejects(one("select public.pos_last_counter_bill(2,'Other')"),/POS_RETRY_NOT_AUTHORIZED/);
  assert.equal((await one("select has_function_privilege('anon','public.pos_last_counter_bill(bigint,text)','EXECUTE') a")).a,false);
  console.log('Ticker uses authoritative split tender and rejects the wrong store and anonymous access.');
 }
 if (process.argv.includes('--with-up-gst')){
  await auth(a1);
  await db.exec("drop trigger if exists fixture_abort on payment_transactions");
  const gh=(await one("select md5(pg_get_functiondef('nm_settlement.place_pos_order_v2(jsonb)'::regprocedure)) h")).h;
  await db.exec("begin;"+file('../touch-sale-up-gst/pos-up-gst.sql')
    .replace('c6ab905e8f80b0c4172aa7b7f971ceef',gh).replace("v_company_code='NMM001'","v_company_code='NM'")+"commit;");
  await db.exec("insert into public.app_config(tenant_id,company_code,key,value,is_active) values (1,'NM','pos_local_gstin','09AAAAA0000A1Z0',true); update public.products set stock=4,gst_percent=18,gst=18 where id=101;");
  const local=p(80,1,100,0,100,{header:{total_gst:15.25}});
  const saved=await submit(local);
  const receipt=await one("select pos_seller_gstin,pos_supply_state,cgst_amount::float8 cgst,sgst_amount::float8 sgst,igst_amount::float8 igst,cess_amount::float8 cess,total_gst::float8 gst from orders where id=$1",[saved.id]);
  assert.deepEqual(receipt,{pos_seller_gstin:'09AAAAA0000A1Z0',pos_supply_state:'09',cgst:7.63,sgst:7.62,igst:0,cess:0,gst:15.25});
  assert.deepEqual(await submit(local),saved);
  const before=await totals();
  await db.exec("update public.products set cess_percent=12 where id=101");
  await assert.rejects(submit(p(81,1,100,0,100,{header:{total_gst:15.25}})),/POS_LOCAL_GST_CESS_REVIEW/);
  assert.deepEqual(await totals(),before);
  await db.exec("update public.products set cess_percent=0 where id=101");
  await assert.rejects(submit(p(82,1,100,0,100,{header:{total_gst:15.25,delivery_charge:5,delivery_charge_percent:5}})),/POS_LOCAL_GST_SERVICE_REVIEW/);
  await db.exec("update public.app_config set value='27AAAAA0000A1Z0' where key='pos_local_gstin'");
  await assert.rejects(submit(p(84,1,100,0,100,{header:{total_gst:15.25}})),/POS_LOCAL_GST_SETUP_INVALID/);
  assert.deepEqual(await totals(),before);
  assert.equal((await one("select count(*)::int count from orders where id<$1 and pos_seller_gstin is not null",[saved.id])).count,0);
  console.log('UP GST snapshots, exact CGST+SGST, safe retry, CESS/service/seller mismatch guards, and historical orders validated.');
 }
 if (process.argv.includes('--with-saved-bills')){
  await auth(a1);
  // Restore test registration after the negative GST setup scenario.
  await db.exec("update public.app_config set value='09AAAAA0000A1Z0' where key='pos_local_gstin'; update public.products set stock=4,mrp=110,barcode='0420' where id=101;");
  const hashes=await one("select md5(pg_get_functiondef('nm_settlement.place_pos_order_v2(jsonb)'::regprocedure)) engine,md5(pg_get_functiondef('public.pos_checkout_once(jsonb)'::regprocedure)) wrapper");
  const migration=file('../touch-sale-bill-view/saved-pos-bills.sql').replace('f04623b86b4c634624866f00e174b9a5',hashes.engine).replace('5cc9fb695d3db4cb3dc6abdd80c169a2',hashes.wrapper);
  await db.exec("begin;"+migration+"commit;");
  const pre=await totals();
  const receipt=await submit(p(100,2,100,120,80,{header:{total_gst:30.51}}));
  assert.deepEqual(await submit(p(100,2,100,120,80,{header:{total_gst:30.51}})),receipt);
  const post=await totals();
  assert.equal(post.orders,pre.orders+1);
  assert.equal(post.stock,2);
  const detail=async ()=>(await one("select public.pos_saved_bill_invoice(1,'NM',$1) saved",[receipt.id])).saved;
  const inv=await detail();
  assert.deepEqual(inv.tenders,{cash:80,upi:120,card:0,cash_tendered:100,cash_change:20});
  assert.equal(inv.items[0].pos_mrp,110);
  assert.equal(inv.items[0].pos_barcode,'0420');
  assert.equal(inv.items[0].gst_amount,30.51);
  assert.equal(inv.pos_supply_state,'09');
  assert.equal((await one("select public.pos_saved_bills(1,'NM',current_date-1,current_date+1,$1) bills",[inv.order_number])).bills[0].id,String(receipt.id));
  await db.exec("update public.products set mrp=999,barcode='changed' where id=101");
  assert.deepEqual(await detail(),inv);
  // Validate history and repeat-print RPCs only read existing data.
  assert.deepEqual(await totals(),post);
  await auth(a3);
  await assert.rejects(detail(),/POS_RETRY_NOT_AUTHORIZED/);
  await auth(a2);
  await db.exec("update public.admin_users set role='cashier' where id=12");
  await assert.rejects(detail(),/POS_BILL_NOT_AVAILABLE/);
  assert.equal((await one("select has_function_privilege('anon','public.pos_saved_bill_invoice(bigint,text,bigint)','EXECUTE') ok")).ok,false);
  console.log('Saved-bill archive: scoped list/detail, stable as-sold snapshots, exact tender/change, no write on reprint.');
 }
 console.log('12 fixture scenarios pass: grants, old route isolation, sale, replay, cash close, no-shift, scope, stock denial, tombstone, failed ledger rollback, numeric approval, reuse denial.');
}catch(e){console.error({message:e.message,where:e.where,code:e.code,detail:e.detail,stack:e.stack?.split('\n').slice(0,4)});process.exitCode=1;}
finally{await db.close();}

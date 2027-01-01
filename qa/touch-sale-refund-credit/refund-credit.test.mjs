import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import assert from 'node:assert/strict';
const db=new PGlite(),file=name=>readFileSync(new URL(name,import.meta.url),'utf8');
const one=async(q,args=[])=>(await db.query(q,args)).rows[0]?.v;
const uid=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0');
const auth=n=>db.query("select set_config('fixture.uid',$1,false)",[uid(n)]);
const submit=(n,{cash=0,upi=0,credit=0,code,customer=201,qty=1,rate=100}={})=>{
  const method=[cash,upi,credit].filter(x=>x>0).length>1?'mixed':upi?'upi':credit?'credit':'cash';
  return one('select pos_checkout_once($1::jsonb) v',[JSON.stringify({
    transaction_id:'tx2_'+uid(n),order_header:{user_id:customer,tenant_id:1,company_code:'NM',cashier_admin_user_id:11,
      order_type:'pos_counter',order_status:'delivered',total_amount:qty*rate,subtotal:qty*rate,total_gst:0,payment_method:method},
    items:[{product_id:101,quantity:qty,rate}],payment:{received:cash+upi+credit,amount:qty*rate,change:0,method,
      tenders:{cash,upi,card:0,...(credit&&{return_credit:credit})},...(credit&&{return_credit_code:code})}
  })]);
};
const request=(id,qty='1')=>one(`select pos_counter_return_save(1,'NM',$1,
  jsonb_build_array(jsonb_build_object('id', (select id::text from order_items where order_id=$1),
  'qty',$2::text,'restock',true)), 'Customer return', $3) v`,[id,qty,crypto.randomUUID()]);
const resolve=(id,action,ref=null)=>one("select pos_refund_resolve(1,'NM',$1,$2,$3) v",[id,action,ref]);
const refundId=ret=>one('select id v from pos_refund_requests where return_id=$1',[ret.id]);
try{
 const initial=file('../touch-sale-v2/checkout-v2-fixture.sql');
 await db.exec(initial.slice(0,initial.indexOf('insert into public.pos_cashier_shifts')));
 await db.exec("alter table public.pos_cashier_shifts alter column tenant_id type uuid using null::uuid; alter table public.pos_cashier_shifts alter column status set default 'open', alter column opened_at set default now();");
 await db.exec(file('../touch-sale-v2/checkout-v2-shift-baseline.sql'));
 await db.exec(file('../touch-sale-v2/checkout-v2-safe-triggers.sql'));
 await db.exec(file('../touch-sale-v2/touch-sale-checkout-and-shifts-v2.sql'));
 await db.exec(`
  create table auth.users(id uuid primary key);
  insert into auth.users select auth_user_id from admin_users;
  alter table order_items add column if not exists is_returned boolean;
  insert into public.users(id,tenant_id,company_code,is_active) values(201,1,'NM',true),(202,1,'NM',true);
  update products set stock=20 where id=101;
  alter table nm_settlement.receipts add column cash_tendered numeric(16,2),add column cash_change numeric(16,2);
 `);
 const legacy=file('../../supabase/legacy-sql/20261020__pos_step7_returns_refunds_shifts.sql');
 await db.exec(legacy.slice(0,legacy.indexOf('CREATE OR REPLACE FUNCTION public.pos_order_returnable_items'))+'\nCOMMIT;');
 await db.exec(file('../touch-sale-returns/partial-returns.sql'));
 await db.exec(file('../touch-sale-returns/return-report.sql'));
 await db.exec(file('./refund-resolution.sql'));
 await db.exec(file('./credit-tender.sql'));
 await db.exec(file('../touch-sale-corrections/correction-exchange.sql'));
 await auth(1);
 const shift=(await one("select pos_cashier_shift_open(1,'NM',500,$1) v",[uid(91)])).id;
 const cashBill=await submit(1,{cash:100});
 // A sale, acceptance and cash settlement on different IST days must not duplicate stock or net sales.
 const cashReturn=await request(cashBill);
 await db.query("update orders set created_at = timestamptz '2024-01-01 18:29:59+00' where id=$1",[cashBill]);
 await db.query("update pos_returns set created_at = timestamptz '2024-01-01 18:30:00+00' where id=$1",[cashReturn.id]);
 const daily=()=>one("select pos_counter_return_totals(1,'NM','2024-01-02','2024-01-03') v");
 assert.deepEqual(await one("select pos_counter_return_totals(1,'NM','2024-01-01','2024-01-02') v"),[]);
 assert.deepEqual(await daily(),[{day:'2024-01-02',count:1,amount:100,pending:100}]);
 const acceptedStock=await one('select stock v from products where id=101');
 const cashReq=await refundId(cashReturn);
 await assert.rejects(resolve(cashReq,'confirm'),/CLAIM_REQUIRED/);
 await resolve(cashReq,'claim');
 assert.equal((await resolve(cashReq,'confirm')).status,'refunded');
 assert.equal((await resolve(cashReq,'confirm')).status,'refunded');
 assert.equal(Number(await one('select count(*) v from pos_cashier_shift_movements')),1);
 assert.deepEqual(await daily(),[{day:'2024-01-02',count:1,amount:100,pending:0}]);
 assert.equal(await one('select stock v from products where id=101'),acceptedStock);
 const upiBill=await submit(2,{upi:100});
 const upiReq=await refundId(await request(upiBill));
 await resolve(upiReq,'claim');
 await assert.rejects(resolve(upiReq,'confirm','x'),/REFERENCE_REQUIRED/);
 await resolve(upiReq,'confirm','BANK-001');
 const dupReq=await refundId(await request(await submit(3,{upi:100})));
 await resolve(dupReq,'claim');
 await assert.rejects(resolve(dupReq,'confirm','bank-001'),/REFERENCE_ALREADY_USED/);
 await resolve(dupReq,'release');
 const issued=await resolve(dupReq,'credit');
 assert.equal((await resolve(dupReq,'credit')).credit_code,issued.credit_code);
 await assert.rejects(resolve(dupReq,'confirm','BANK-002'),/ALREADY_RESOLVED/);
 const code=issued.credit_code;
 assert.equal(Number(await one("select pos_return_credit_balance(1,'NM',201,$1) v",[code])),100);
 await assert.rejects(submit(4,{credit:100,code,customer:202}),/RETURN_CREDIT_UNAVAILABLE/);
 assert.equal(Number(await one('select count(*) v from orders')),3);
 const saved=await submit(5,{cash:60,credit:40,code});
 assert.equal(await submit(5,{cash:60,credit:40,code}),saved);
 assert.equal(Number(await one("select pos_return_credit_balance(1,'NM',201,$1) v",[code])),60);
 await assert.rejects(submit(6,{credit:100,code}),/RETURN_CREDIT_UNAVAILABLE/);
 assert.equal(Number(await one('select count(*) v from orders')),4);
 await submit(7,{credit:60,rate:100,qty:1,cash:40,code});
 await assert.rejects(one("select pos_return_credit_balance(1,'NM',201,$1) v",[code]),/RETURN_CREDIT_UNAVAILABLE/);
 assert.equal(Number(await one('select sum(amount) v from nm_settlement.return_credit_redemptions')),100);
 await assert.rejects(db.query("update orders set order_status='cancelled' where id=$1",[saved]),/requires the store-credit reversal workflow/);
 const correctionBill=await submit(8,{cash:200,qty:2});
 const lineFor=async id=>String(await one('select id v from order_items where order_id=$1',[id]));
 const adjust=(id,line,qty,purpose,key,reason='Incorrect bill entry')=>one(
   "select pos_counter_adjustment_save(1,'NM',$1,$2::jsonb,$3,$4,$5) v",
   [id,JSON.stringify([{id:line,qty:String(qty),restock:true}]),purpose,reason,key]);
 const correctionLine=await lineFor(correctionBill), correctionKey=uid(801);
 await assert.rejects(adjust(correctionBill,correctionLine,1,'correction',uid(800)),/FULL_BILL/);
 const corrected=await adjust(correctionBill,correctionLine,2,'correction',correctionKey);
 assert.deepEqual(await adjust(correctionBill,correctionLine,2,'correction',correctionKey),corrected);
 await assert.rejects(adjust(correctionBill,correctionLine,2,'correction',correctionKey,'Different reason'),/ADJUSTMENT_CONFLICT/);
 const exchangeBill=await submit(9,{cash:100}), exchangeLine=await lineFor(exchangeBill);
 const exchanged=await adjust(exchangeBill,exchangeLine,1,'exchange',uid(802),'Wrong size');
 const exchangeCredit=await resolve(await refundId(exchanged),'credit');
 assert.ok(exchangeCredit.credit_code);
 const replacement=await submit(11,{credit:100,code:exchangeCredit.credit_code});
 const history=await one("select pos_counter_adjustment_history(1,'NM',$1) v",[exchangeBill]);
 assert.equal(history[0].purpose,'exchange');
 assert.equal(history[0].replacement_bills[0].id,String(replacement));
 const walkIn=await submit(10,{cash:100,customer:null});
 await assert.rejects(adjust(walkIn,await lineFor(walkIn),1,'exchange',uid(803)),/CUSTOMER_REQUIRED/);
 const closed=await one("select pos_cashier_shift_close($1,1000,$2,'NM',1) v",[shift,uid(92)]);
 assert.equal(closed.expected_cash,1000);
 await auth(2);
 await assert.rejects(one("select pos_refunds_list(1,'NM') v"),/NOT_AUTHORIZED/);
 await auth(3);
 await assert.rejects(one("select pos_refunds_list(1,'NM') v"),/NOT_AUTHORIZED/);
 console.log('PASS: refund claim/replay, cash shift, UPI reference, exact credit redemption, wrong customer and rollback.');
} catch(e){console.error(e.message,e.where||'',e.detail||''); process.exitCode=1;}
finally {await db.close();}

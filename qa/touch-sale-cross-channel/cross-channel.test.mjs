import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {PGlite} from '@electric-sql/pglite';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
test('website, Android and POS use the same stock, with replay and one wallet debit', async () => {
  const db = new PGlite();
  try {
    const base = read('../touch-sale-v2/checkout-v2-fixture.sql');
    await db.exec(base.slice(0, base.indexOf('insert into public.pos_cashier_shifts')).replaceAll("'NM'", "'NMM001'"));
    await db.exec(`
      alter table public.pos_cashier_shifts alter column tenant_id type uuid using null::uuid,
        alter column status set default 'open', alter column opened_at set default now();
      alter table public.orders alter column total_gst set default 0,
        alter column offer_discount set default 0, alter column manual_discount_value set default 0,
        alter column points_discount set default 0;
      create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
      insert into auth.users values('00000000-0000-4000-8000-000000000020','buyer@example.invalid',now());
      insert into public.users(id,tenant_id,company_code,name,email,is_active)
        values(91,1,'NMM001','Fixture','buyer@example.invalid',true);
      create table public.wallet_master(id bigint primary key,user_id bigint,tenant_id bigint,company_code text,
        balance numeric,is_active boolean,updated_at timestamptz);
      insert into public.wallet_master values(8,91,1,'NMM001',200,true,now());
      create table public.wallet_transactions(tenant_id bigint,company_code text,wallet_id bigint,user_id bigint,
        amount numeric,type text,reason text,reference_id bigint,reference_number text,opening_balance numeric,
        closing_balance numeric,narration text,status text,entry_type text,currency text,reference_type text);
      create sequence public.website_order_number_seq;
      create schema extensions;
      create function extensions.digest(bytea,text) returns bytea language sql immutable as
        $$select pg_catalog.sha256($1)$$;
      create function auth.role() returns text language sql stable as
        $$select current_setting('fixture.role',true)$$;
    `);
    for (const file of ['checkout-v2-shift-baseline.sql','checkout-v2-safe-triggers.sql','touch-sale-checkout-and-shifts-v2.sql']) {
      await db.exec(read('../touch-sale-v2/'+file));
    }
    await db.exec(read('./website-checkout-scope.review.sql'));
    await db.exec(read('./android-wallet-upstream.fixture.sql'));
    await db.exec(read('./android-pincode-upstream.fixture.sql'));
    const query = async (sql, args) => (await db.query(sql,args)).rows[0];
    await db.exec(`
      select set_config('fixture.uid','00000000-0000-0000-0000-000000000001',false);
      select set_config('fixture.role','service_role',false);
      select public.pos_cashier_shift_open(1,'NMM001',0,'00000000-0000-0000-0000-000000000101');
      update public.products set stock=1 where id=101;
    `);
    const web = (key, product=101) => query(`
      select * from public.place_website_order_confirmed(
        '00000000-0000-0000-0000-000000000020','Fixture','9000000010','Fixture address','','212207',
        'cod',$1,jsonb_build_array(jsonb_build_object('product_id',$2::bigint,'quantity',1)),100,12000)`, [key,product]);
    const android = (id, wallet = 0) => query(`
      select * from public.place_app_order_with_pincode(
        '00000000-0000-4000-8000-000000000020','Fixture','9000000010','Fixture address','','212207',
        'cod',$1,jsonb_build_array(jsonb_build_object('product_id',101,'quantity',1)),100,$2,'buyer@example.invalid')`,
      ['10000000-0000-4000-8000-'+String(id).padStart(12,'0'), wallet]);
    const pos = id => query('select public.pos_checkout_once($1) as id',[JSON.stringify({
      transaction_id:'tx2_00000000-0000-0000-0000-'+String(id).padStart(12,'0'),
      order_header:{tenant_id:1,company_code:'NMM001',cashier_admin_user_id:11,order_type:'pos_counter',
        order_status:'delivered',total_amount:100,subtotal:100,total_gst:0,payment_method:'cash'},
      items:[{product_id:101,quantity:1,rate:100}],
      payment:{received:100,amount:100,change:0,method:'cash',tenders:{cash:100,card:0,upi:0}},
    })]);
    const stock = () => query('select stock from public.products where id=101');
    const counts = () => query(`select (select count(*)::int from public.orders) as orders,
      (select count(*)::int from nm_settlement.receipts where order_id is not null) as receipts`);
    const website = await web('fixture-web-first');
    assert.ok(website.id);
    assert.deepEqual(await web('fixture-web-first'),website);
    assert.equal(Number((await stock()).stock),0);
    await assert.rejects(pos(1),/INSUFFICIENT_STOCK/);
    await assert.rejects(android(1,120),/not enough stock/);
    assert.deepEqual(await counts(),{orders:1,receipts:0});
    await db.exec('update public.products set stock=1 where id=101'); // isolated restock for reversed order
    const counter = await pos(2);
    assert.deepEqual(await pos(2),counter);
    assert.equal(Number((await stock()).stock),0);
    await assert.rejects(web('fixture-web-second'),/Insufficient stock/);
    assert.deepEqual(await counts(),{orders:2,receipts:1});
    await assert.rejects(android(2,120),/not enough stock/);
    assert.equal(Number((await query('select balance from public.wallet_master')).balance),200);
    await db.exec('update public.products set stock=1 where id=101');
    const mobile = await android(3,120);
    assert.equal(mobile.payment_status,'paid');
    assert.deepEqual(await android(3,120),mobile);
    assert.equal(Number((await stock()).stock),0);
    assert.equal(Number((await query('select balance from public.wallet_master')).balance),80);
    assert.equal((await query('select count(*)::int as n from public.wallet_transactions')).n,1);
    await assert.rejects(pos(3),/INSUFFICIENT_STOCK/);
    await assert.rejects(web('fixture-android-first'),/Insufficient stock/);
    assert.deepEqual(await counts(),{orders:3,receipts:1});
    await assert.rejects(web('fixture-other-scope',102),/Product not found/);
    assert.equal(Number((await query('select stock from public.products where id=102')).stock),10);
    await db.exec("select set_config('fixture.role','authenticated',false)");
    await assert.rejects(web('fixture-no-server-role'),/requires the server role/);
    assert.deepEqual(await counts(),{orders:3,receipts:1});
  } finally {await db.close();}
});

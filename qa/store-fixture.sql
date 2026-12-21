-- Synthetic-only schema, never run against AppHost.
create role authenticated;
create role anon;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$
  select current_setting('fixture.user_id')::uuid
$$;
grant usage on schema auth to authenticated;
create table companies(id bigint primary key, company_code text unique, status text);
create table admin_users(id bigint primary key, tenant_id bigint references companies,
 company_code text, auth_user_id uuid unique, role text, is_active boolean, status text);
insert into companies values (1,'A','active'),(2,'B','active');
insert into admin_users
select n,case when n<=3 then 1 else 2 end, case when n<=3 then 'A' else 'B' end,
 ('00000000-0000-0000-0000-00000000000'||n)::uuid,
 (array['cashier','manager','admin'])[((n-1)%3)+1],true,'active' from generate_series(1,6) n;
create table products(id bigint primary key,tenant_id bigint,company_code text,stock int check(stock>=0));
insert into products values(1,1,'A',10),(2,2,'B',8);
create table orders(id bigint generated always as identity primary key,tenant_id bigint,
 company_code text,total_amount numeric,payment_status text, payment_method text default 'cash',cashier_shift_id bigint);
create table movements(order_id bigint references orders, units int);
create table payments(order_id bigint references orders, amount numeric);
create table wallet(tenant_id bigint primary key, balance numeric check(balance>=0));
insert into wallet values(1,200),(2,350);
alter table products enable row level security;
alter table orders enable row level security;
alter table admin_users enable row level security;
grant select on admin_users,products,orders to authenticated;
create policy own_profile on admin_users for select to authenticated using (auth_user_id=auth.uid());
create policy store_products on products for select to authenticated using (
 exists(select 1 from admin_users a where a.tenant_id=products.tenant_id and a.company_code=products.company_code and a.is_active));
create policy store_orders on orders for select to authenticated using (
 exists(select 1 from admin_users a where a.tenant_id=orders.tenant_id and a.company_code=orders.company_code and a.is_active));
-- A small stand-in for the existing RPC. Exercise the new wrapper and rollback only.
create function place_order_atomic(p jsonb) returns bigint language plpgsql as $$
declare
  t bigint := (p#>>'{order_header,tenant_id}')::bigint;
  c text := p#>>'{order_header,company_code}';
  due numeric := (p#>>'{order_header,total_amount}')::numeric;
  oid bigint;
begin
  insert into public.orders(tenant_id,company_code,total_amount,payment_status,payment_method)
    values(t,c,due,'paid',p#>>'{order_header,payment_method}') returning id into oid;
  insert into public.payments values(oid,(p#>>'{payment,amount}')::numeric);
  update public.products set stock=stock-1 where id=(p#>>'{items,0,product_id}')::bigint and tenant_id=t and company_code=c and stock>=1;
  if not found then raise exception 'Stock rejected'; end if;
  insert into public.movements values(oid,-1);
  return oid;
end $$;
alter table companies add column is_active boolean not null default true;
create function public.admin_adjust_wallet_atomic(bigint,bigint,text,numeric,text,text)
returns boolean language plpgsql as $$
begin
  update public.wallet set balance=balance+case when $5='credit' then $4 else -$4 end
    where tenant_id=$2 and $1=7 and ($5='credit' or balance >= $4);
  return found;
end $$;

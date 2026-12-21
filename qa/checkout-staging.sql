-- Isolated staging only. Requires the existing authenticated atomic checkout.
begin;
create schema if not exists nm_settlement;
revoke all on schema nm_settlement from public, anon, authenticated;
create table if not exists nm_settlement.receipts (
  tenant text not null, company text not null, request_id text not null,
  actor uuid not null, request_digest bytea not null,
  order_id bigint unique, cash numeric(16,2) not null, upi numeric(16,2) not null,
  card numeric(16,2) not null, created_at timestamptz not null default now(),
  primary key (tenant, company, request_id)
);
alter table nm_settlement.receipts enable row level security;
revoke all on nm_settlement.receipts from public, anon, authenticated;

create or replace function public.place_order_once(p_payload jsonb)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  h jsonb := p_payload->'order_header';
  pay jsonb := p_payload->'payment';
  t text := h->>'tenant_id';
  c text := h->>'company_code';
  k text := p_payload->>'transaction_id';
  uid uuid := auth.uid();
  d bytea := sha256(convert_to(p_payload::text,'UTF8'));
  x numeric := (pay#>>'{tenders,cash}')::numeric;
  y numeric := (pay#>>'{tenders,upi}')::numeric;
  z numeric := (pay#>>'{tenders,card}')::numeric;
  gross numeric := (pay->>'received')::numeric;
  change_due numeric := (pay->>'change')::numeric;
  due numeric := (h->>'total_amount')::numeric;
  saved bigint;
  active_shift bigint;
begin
  if uid is null or not exists (
    select 1 from public.admin_users a join public.companies co on co.id = a.tenant_id
    where a.auth_user_id = uid and a.id::text = h->>'cashier_admin_user_id'
      and a.tenant_id::text = t and a.company_code = c and co.company_code = c
      and a.is_active is true and a.status = 'active' and co.is_active and co.status = 'active'
      and a.role in ('super_admin','admin','manager','cashier')
  ) then raise exception 'Store and cashier required'; end if;
  if k is null or length(k) not between 12 and 100 or h->>'order_type' is distinct from 'pos_counter'
    or not coalesce(x >= 0 and y >= 0 and z >= 0 and change_due >= 0
      and x=round(x,2) and y=round(y,2) and z=round(z,2) and gross=round(gross,2)
      and gross < 1e14 and gross-change_due=due and x+y+z=due
      and (pay->>'amount')::numeric=due and pay->>'method'=h->>'payment_method'
      and pay->>'method'=case when (x>0)::int+(y>0)::int+(z>0)::int > 1 then 'mixed'
        when y>0 then 'upi' when z>0 then 'card' else 'cash' end,false)
  then raise exception 'Invalid settlement'; end if;

  insert into nm_settlement.receipts(tenant,company,request_id,actor,request_digest,cash,upi,card)
    values(t,c,k,uid,d,x,y,z) on conflict do nothing;
  if not found then
    select r.order_id into saved from nm_settlement.receipts r
      where r.tenant=t and r.company=c and r.request_id=k and r.actor=uid and r.request_digest=d;
    if saved is null then raise exception 'Request mismatch'; end if;
    return saved;
  end if;
  select s.id into strict active_shift from public.pos_cashier_shifts s
    where s.admin_user_id::text=h->>'cashier_admin_user_id' and s.tenant_id::text=t
      and s.company_code=c and s.status='open' for update;
  saved := public.place_order_atomic(p_payload);
  if saved is null or saved <= 0 or not exists (
    select 1 from public.orders o where o.id=saved and o.tenant_id::text=t and o.company_code=c
    and o.total_amount=due and o.payment_status='paid'
  ) then raise exception 'Order confirmation mismatch'; end if;
  update public.orders set cashier_shift_id=active_shift
    where id=saved and (cashier_shift_id is null or cashier_shift_id=active_shift);
  if not found then raise exception 'Conflicting cashier shift'; end if;
  update nm_settlement.receipts r set order_id=saved
    where r.tenant=t and r.company=c and r.request_id=k;
  return saved;
end $$;
revoke all on function public.place_order_once(jsonb) from public, anon;
grant execute on function public.place_order_once(jsonb) to authenticated;
commit;

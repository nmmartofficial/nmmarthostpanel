-- Review only: do not install in production outside the database release gate.
begin;
create table public.pos_bill_feedback (
  order_id bigint primary key references public.orders(id) on delete restrict,
  tenant_id bigint not null check (tenant_id > 0),
  company_code text not null check (char_length(company_code) between 1 and 32),
  rating smallint not null check (rating between 1 and 5),
  comment text not null default '' check (char_length(comment) <= 500),
  created_at timestamptz not null default statement_timestamp(),
  created_by uuid not null default auth.uid()
);
alter table public.pos_bill_feedback enable row level security;
alter table public.pos_bill_feedback force row level security;
revoke all on public.pos_bill_feedback from public, anon, authenticated;
grant select on public.pos_bill_feedback to authenticated;
grant insert (order_id, tenant_id, company_code, rating, comment) on public.pos_bill_feedback to authenticated;
create policy pos_bill_feedback_read on public.pos_bill_feedback for select to authenticated
  using (nm_access.is_admin(tenant_id,company_code));
create policy pos_bill_feedback_add on public.pos_bill_feedback for insert to authenticated
  with check (nm_access.is_admin(tenant_id,company_code) and exists (
    select 1 from public.orders o
    where o.id=pos_bill_feedback.order_id
      and o.tenant_id=pos_bill_feedback.tenant_id and o.company_code=pos_bill_feedback.company_code
      and o.order_type='pos_counter' and o.cashier_admin_user_id is not null
  ));
commit;

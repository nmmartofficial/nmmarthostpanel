-- Staging only. Apply after checkout-staging.sql, on a reviewed copy.
begin;
create table if not exists nm_settlement.adjustments (
  request_id uuid primary key, actor uuid not null, request_digest bytea not null,
  created_at timestamptz not null default now()
);
alter table nm_settlement.adjustments enable row level security;
revoke all on nm_settlement.adjustments from public, anon, authenticated;
create or replace function public.adjust_wallet_once(
 p_user_id bigint, p_tenant_id bigint, p_company_code text, p_amount numeric,
 p_type text, p_reason text, p_request_id uuid
) returns boolean language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  d bytea := sha256(convert_to(jsonb_build_array(p_user_id,p_tenant_id,p_company_code,p_amount,p_type,p_reason)::text,'UTF8'));
begin
  if uid is null or not exists (
    select 1 from public.admin_users a join public.companies co on co.id = a.tenant_id
    where a.auth_user_id=uid and a.tenant_id=p_tenant_id and a.company_code=p_company_code
      and co.company_code=p_company_code and co.is_active and co.status='active'
      and a.is_active and a.status='active' and a.role in ('super_admin','admin')
  ) then raise exception 'Active store administrator required'; end if;
  if not coalesce(p_amount>0 and p_amount<1e14 and round(p_amount,2)=p_amount
    and p_type in ('credit','debit') and length(trim(p_reason))>0 and p_user_id>0,false)
    then raise exception 'Invalid wallet entry'; end if;
  insert into nm_settlement.adjustments(request_id,actor,request_digest)
    values(p_request_id,uid,d) on conflict do nothing;
  if not found then
    if not exists (select 1 from nm_settlement.adjustments where request_id=p_request_id
      and actor=uid and request_digest=d) then raise exception 'Request mismatch'; end if;
    return true;
  end if;
  if public.admin_adjust_wallet_atomic(p_user_id,p_tenant_id,p_company_code,p_amount,p_type,p_reason)
    is distinct from true then raise exception 'Wallet entry not confirmed'; end if;
  return true;
end $$;
revoke all on function public.adjust_wallet_once(bigint,bigint,text,numeric,text,text,uuid) from public,anon;
grant execute on function public.adjust_wallet_once(bigint,bigint,text,numeric,text,text,uuid) to authenticated;
commit;

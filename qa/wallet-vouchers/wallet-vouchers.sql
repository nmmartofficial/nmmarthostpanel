-- Additive. Apply to the reviewed AppHost project only. Existing wallet functions are unchanged.
begin;
create table nm_settlement.wallet_vouchers (
  id bigint generated always as identity primary key,
  tenant_id bigint not null,
  company_code text not null,
  actor uuid not null,
  request_id uuid not null,
  voucher_date date,
  request jsonb,
  receipt jsonb,
  created_at timestamptz not null default now(),
  unique (tenant_id, company_code, actor, request_id),
  check ((receipt is null and voucher_date is null and request is null)
      or (receipt is not null and voucher_date is not null and request is not null))
);
create index wallet_vouchers_history on nm_settlement.wallet_vouchers
  (tenant_id, company_code, voucher_date desc, id desc) where receipt is not null;
alter table nm_settlement.wallet_vouchers enable row level security;
revoke all on nm_settlement.wallet_vouchers from public, anon, authenticated;

create function nm_settlement.assert_wallet_voucher_admin(p_tenant bigint,p_company text)
returns uuid language plpgsql security invoker set search_path='' as $$
declare v_actor uuid := auth.uid();
begin
  if v_actor is null or not exists (
    select 1 from public.admin_users a join public.companies c on c.id=a.tenant_id and c.company_code=a.company_code
    where a.auth_user_id=v_actor and a.tenant_id=p_tenant and a.company_code=p_company
      and a.is_active and a.status='active' and a.role='super_admin' and c.is_active and c.status='active'
  ) then raise exception 'Active store super admin required' using errcode='42501'; end if;
  return v_actor;
end $$;
revoke all on function nm_settlement.assert_wallet_voucher_admin(bigint,text) from public,anon,authenticated;

-- The exposed entry point needs elevation to read/write the private voucher table; authorization is checked on every call.
create function public.admin_wallet_voucher(p_tenant bigint,p_company text,p_request uuid,p_action text,p_payload jsonb default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_actor uuid := nm_settlement.assert_wallet_voucher_admin(p_tenant,p_company);
  v_prior nm_settlement.wallet_vouchers%rowtype;
  v_id bigint;
  v_date date;
  v_type text;
  v_account text;
  v_line record;
  v_amount numeric;
  v_user bigint;
  v_rows jsonb := '[]'::jsonb;
  v_total numeric := 0;
  v_no text;
  v_receipt jsonb;
begin
  if p_request is null or p_action is null or p_action not in ('save','check','close') then
    raise exception 'Invalid voucher request' using errcode='22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('nm.wallet-voucher:' || p_tenant::text || ':' || p_company || ':' || v_actor::text || ':' || p_request::text,0));
  select * into v_prior from nm_settlement.wallet_vouchers
    where tenant_id=p_tenant and company_code=p_company and actor=v_actor and request_id=p_request;
  if found then
    if v_prior.receipt is null then return jsonb_build_object('status','closed'); end if;
    if p_action='save' and p_payload is distinct from v_prior.request then
      return jsonb_build_object('status','mismatch');
    end if;
    return jsonb_build_object('status','saved','receipt',v_prior.receipt);
  end if;
  if p_action='check' then return jsonb_build_object('status','not_found'); end if;
  if p_action='close' then
    insert into nm_settlement.wallet_vouchers(tenant_id,company_code,actor,request_id) values(p_tenant,p_company,v_actor,p_request);
    return jsonb_build_object('status','closed');
  end if;

  -- An exception rolls back every change within this block before a failure result is returned.
  begin
    if jsonb_typeof(p_payload) is distinct from 'object' or octet_length(p_payload::text)>24000
       or jsonb_typeof(p_payload->'lines') is distinct from 'array' then
      return jsonb_build_object('status','rejected','reason','Invalid voucher details.');
    end if;
    v_type := p_payload->>'type';
    v_account := p_payload->>'account';
    v_date := (p_payload->>'date')::date;
    if v_type is null or v_type not in ('Receipt','Payment') or v_account is null or v_account not in ('Cash','Bank')
       or v_date is null or v_date > (now() at time zone 'Asia/Kolkata')::date or v_date < date '2000-01-01'
       or jsonb_array_length(p_payload->'lines') not between 1 and 50 then
      return jsonb_build_object('status','rejected','reason','Select a valid date, Cash or Bank, and 1–50 lines.');
    end if;
    for v_line in select value, ordinality from jsonb_array_elements(p_payload->'lines') with ordinality loop
      if jsonb_typeof(v_line.value) is distinct from 'object' or coalesce(v_line.value->>'user_id','') !~ '^[1-9][0-9]{0,18}$'
         or coalesce(v_line.value->>'amount','') !~ '^[0-9]{1,10}(\.[0-9]{1,2})?$'
         or length(coalesce(v_line.value->>'remarks',''))>150 then
        return jsonb_build_object('status','rejected','reason','An entry has an invalid customer, amount or remark.');
      end if;
      v_user := (v_line.value->>'user_id')::bigint;
      v_amount := (v_line.value->>'amount')::numeric;
      if v_amount <= 0 or not exists(select 1 from public.users u where u.id=v_user and u.tenant_id=p_tenant and u.company_code=p_company and u.is_active is distinct from false) then
        return jsonb_build_object('status','rejected','reason','Select active customers and positive amounts.');
      end if;
      v_total := v_total + v_amount;
      v_rows := v_rows || jsonb_build_array(jsonb_build_object(
        'user_id',v_user::text,'amount',v_amount,'remarks',coalesce(v_line.value->>'remarks',''),
        'name',(select coalesce(nullif(btrim(u.name),''),'Customer #' || v_user::text) from public.users u where u.id=v_user and u.tenant_id=p_tenant and u.company_code=p_company)
      ));
    end loop;

    -- Allocate once. Keep original wallet ledger implementation and its scoped locks.
    -- Lock customers in stable order to prevent opposite voucher line ordering from deadlocking.
    v_id := nextval(pg_get_serial_sequence('nm_settlement.wallet_vouchers','id')::regclass);
    v_no := 'WV-' || v_id::text;
    for v_line in select value, ordinality from jsonb_array_elements(v_rows) with ordinality order by (value->>'user_id')::bigint, ordinality loop
      if public.admin_adjust_wallet_atomic((v_line.value->>'user_id')::bigint,p_tenant,p_company,
        (v_line.value->>'amount')::numeric,case when v_type='Receipt' then 'credit' else 'debit' end,v_no) is distinct from true then
        raise exception 'Wallet update not confirmed' using errcode='22023';
      end if;
    end loop;
    v_receipt := jsonb_build_object('id',v_id::text,'number',v_no,'request_id',p_request,
      'store',(select name from public.companies where id=p_tenant and company_code=p_company),
      'date',v_date,'type',v_type,'account',v_account,'posted_at',now(),'lines',v_rows,'total',v_total);
    insert into nm_settlement.wallet_vouchers(id,tenant_id,company_code,actor,request_id,voucher_date,request,receipt)
      overriding system value values(v_id,p_tenant,p_company,v_actor,p_request,v_date,p_payload,v_receipt);
    return jsonb_build_object('status','saved','receipt',v_receipt);
  exception when data_exception or check_violation or not_null_violation or foreign_key_violation then
    return jsonb_build_object('status','rejected','reason',
      case when sqlerrm='Wallet overdraw denied' then 'Insufficient wallet balance. No voucher entries were posted.'
        else 'Voucher could not be posted. No voucher entries were posted.' end);
  end;
end $$;
revoke all on function public.admin_wallet_voucher(bigint,text,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.admin_wallet_voucher(bigint,text,uuid,text,jsonb) to authenticated;

create function public.admin_wallet_voucher_history(p_tenant bigint,p_company text,p_from date,p_to date,p_before_date date default null,p_before_id bigint default null)
returns setof jsonb language plpgsql stable security definer set search_path='' as $$
begin
  perform nm_settlement.assert_wallet_voucher_admin(p_tenant,p_company);
  if p_from is null or p_to is null or p_from>p_to or (p_before_date is null)<>(p_before_id is null)
    then raise exception 'Invalid date range or page' using errcode='22023'; end if;
  return query select v.receipt from nm_settlement.wallet_vouchers v
    where v.tenant_id=p_tenant and v.company_code=p_company and v.receipt is not null
      and v.voucher_date between p_from and p_to
      and (p_before_id is null or (v.voucher_date,v.id)<(p_before_date,p_before_id))
    order by v.voucher_date desc,v.id desc limit 51;
end $$;
revoke all on function public.admin_wallet_voucher_history(bigint,text,date,date,date,bigint) from public,anon,authenticated;
grant execute on function public.admin_wallet_voucher_history(bigint,text,date,date,date,bigint) to authenticated;
commit;

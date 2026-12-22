begin;
create table nm_settlement.rollout(tenant_id bigint not null references public.companies(id),company_code text not null,checkout_enabled boolean not null default false,overrides_enabled boolean not null default false,primary key(tenant_id,company_code));
alter table nm_settlement.rollout enable row level security;
revoke all on nm_settlement.rollout from public,anon,authenticated,service_role;
create function public.pos_v2_ready(p_tenant_id bigint,p_company_code text) returns boolean language plpgsql stable security definer set search_path='' as $$
begin
 perform nm_settlement.cashier(p_tenant_id,p_company_code);
 return exists(select from nm_settlement.rollout where tenant_id=p_tenant_id and company_code=p_company_code and checkout_enabled);
end $$;
revoke all on function public.pos_v2_ready(bigint,text) from public,anon,service_role;
grant execute on function public.pos_v2_ready(bigint,text) to authenticated;
do $gate$
declare d text; old text;
begin
 d:=pg_get_functiondef('public.pos_checkout_once(jsonb)'::regprocedure);
 old:=' SELECT s.id INTO STRICT sid FROM public.pos_cashier_shifts s';
 if strpos(d,old)=0 then raise exception 'Checkout gate anchor missing';end if;
 d:=replace(d,old,$line$
 PERFORM 1 FROM nm_settlement.rollout WHERE tenant_id=t AND company_code=c AND checkout_enabled FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'POS_V2_NOT_ENABLED'; END IF;
 SELECT s.id INTO STRICT sid FROM public.pos_cashier_shifts s$line$);
 execute d;
 d:=pg_get_functiondef('public.authorize_pos_override_v2(text,bigint,numeric,numeric,bigint,text,text,text)'::regprocedure);
 old:=$line$  IF NULLIF(BTRIM(p_reason), '') IS NULL THEN$line$;
 if strpos(d,old)=0 then raise exception 'Override gate anchor missing';end if;
 d:=replace(d,old,$line$  PERFORM 1 FROM nm_settlement.rollout WHERE tenant_id=p_tenant_id AND company_code=p_company_code AND checkout_enabled AND overrides_enabled FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'POS_V2_OVERRIDE_NOT_ENABLED'; END IF;
  IF NULLIF(BTRIM(p_reason), '') IS NULL THEN$line$);
 execute d;
end $gate$;
notify pgrst,'reload schema';
commit;

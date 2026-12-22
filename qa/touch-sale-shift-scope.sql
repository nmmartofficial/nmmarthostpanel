-- Candidate only: validate isolated and use reviewed operations approval before production.
-- No history rewrite. Abort atomically if any shift, movement or linked bill exists.
-- Apply alongside reviewed POS checkout repair; this migration does not repair checkout.
-- Return RPCs, order schema, movement IDs and primary shift IDs are unchanged.
begin;
set local search_path = pg_catalog;
set local lock_timeout = '3s';
set local statement_timeout = '15s';
lock table public.pos_cashier_shifts in access exclusive mode;
do $upgrade$
declare
  routine record;
  seen integer := 0;
  ddl text;
  staff_rule constant text := 'AND admin_user.tenant_id = p_tenant_id';
  company_rule constant text := $scope$
     AND EXISTS (
       SELECT 1 FROM public.companies c
        WHERE c.id = p_tenant_id AND c.company_code = p_company_code
          AND c.is_active IS TRUE AND LOWER(COALESCE(c.status, '')) = 'active'
     )$scope$;
  order_rule constant text := 'order_row.cashier_shift_id = v_shift.id';
  order_scope constant text := $scope$
         AND order_row.tenant_id = v_shift.tenant_id
         AND order_row.company_code = v_shift.company_code$scope$;
  new_signature text;
begin
  if exists(select 1 from public.pos_cashier_shifts)
    or exists(select 1 from public.pos_cashier_shift_movements)
    or exists(select 1 from public.orders where cashier_shift_id is not null) then
    raise exception 'Shift history requires a verified tenant mapping';
  end if;
  if (select count(*) from pg_attribute where attrelid in ('public.admin_users'::regclass,'public.orders'::regclass)
      and attname='tenant_id' and atttypid='bigint'::regtype and not attisdropped) <> 2
    or not exists(select 1 from pg_attribute where attrelid='public.pos_cashier_shifts'::regclass
      and attname='tenant_id' and atttypid='uuid'::regtype and not attisdropped)
  then raise exception 'Unexpected tenant schema'; end if;
  alter table public.pos_cashier_shifts alter column tenant_id type bigint using null::bigint;
  for routine in
    select p.oid, p.proname, p.proowner, p.prosecdef, p.proargnames,
      pg_get_functiondef(p.oid) as definition, oidvectortypes(p.proargtypes) as args
    from pg_proc p where p.pronamespace='public'::regnamespace and p.proname in
      ('pos_cashier_shift_current','pos_cashier_shift_open','pos_cashier_shift_record_movement','pos_cashier_shift_close')
  loop
    if pg_get_userbyid(routine.proowner) <> current_user or not routine.prosecdef
      or not has_function_privilege('authenticated',routine.oid,'EXECUTE')
      or has_function_privilege('anon',routine.oid,'EXECUTE')
    then raise exception 'Review owner and grants for %',routine.proname; end if;
    ddl := replace(routine.definition,'p_tenant_id uuid','p_tenant_id bigint');
    if ddl=routine.definition or strpos(ddl,staff_rule)=0 then
      raise exception 'Unexpected tenant authorization in %',routine.proname;
    end if;
    ddl := replace(ddl,staff_rule,staff_rule||company_rule);
    if routine.proname in ('pos_cashier_shift_record_movement','pos_cashier_shift_close') then
      if strpos(ddl,order_rule)=0 then raise exception 'Unexpected order scope in %',routine.proname; end if;
      ddl := replace(ddl,order_rule,order_rule||order_scope);
    end if;
    select string_agg(case when routine.proargnames[i]='p_tenant_id' then 'bigint' else arg end,', ' order by i)
      into new_signature from unnest(string_to_array(routine.args,', ')) with ordinality as a(arg,i);
    execute format('drop function public.%I(%s)',routine.proname,routine.args);
    execute ddl;
    execute format('revoke all on function public.%I(%s) from public,anon',routine.proname,new_signature);
    execute format('grant execute on function public.%I(%s) to authenticated',routine.proname,new_signature);
    seen := seen+1;
  end loop;
  if seen<>4 then raise exception 'Expected four shift routines'; end if;
end $upgrade$;
notify pgrst,'reload schema';
commit;

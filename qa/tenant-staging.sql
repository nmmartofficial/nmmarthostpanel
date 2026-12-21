-- Only for a disposable, reviewed staging copy. No data conversion.
-- Preserve existing function bodies. Reject any non-empty shift history or unexpected owner.
begin;
set local search_path = pg_catalog;
set local lock_timeout = '3s';
lock table public.pos_cashier_shifts in access exclusive mode;
do $upgrade$
declare
  routine record;
  seen integer := 0;
  ddl text;
  new_signature text;
begin
  if exists(select 1 from public.pos_cashier_shifts) then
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
      ('pos_order_returnable_items','process_pos_return','pos_cashier_shift_current',
       'pos_cashier_shift_open','pos_cashier_shift_record_movement','pos_cashier_shift_close')
  loop
    if pg_get_userbyid(routine.proowner) <> current_user or not routine.prosecdef
      or not has_function_privilege('authenticated',routine.oid,'EXECUTE')
      or has_function_privilege('anon',routine.oid,'EXECUTE')
    then raise exception 'Review owner and grants for %',routine.proname; end if;
    ddl := replace(routine.definition,'p_tenant_id uuid','p_tenant_id bigint');
    if ddl=routine.definition then raise exception 'Unexpected argument in %',routine.proname; end if;
    select string_agg(case when routine.proargnames[i]='p_tenant_id' then 'bigint' else arg end,', ' order by i)
      into new_signature from unnest(string_to_array(routine.args,', ')) with ordinality as a(arg,i);
    execute format('drop function public.%I(%s)',routine.proname,routine.args);
    execute ddl;
    execute format('revoke all on function public.%I(%s) from public,anon',routine.proname,new_signature);
    execute format('grant execute on function public.%I(%s) to authenticated',routine.proname,new_signature);
    seen := seen+1;
  end loop;
  if seen<>6 then raise exception 'Expected six routines'; end if;
end $upgrade$;
notify pgrst,'reload schema';
commit;

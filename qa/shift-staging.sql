-- Reviewed staging only. Only count the cash share of a known, balanced split.
begin;
set local search_path = pg_catalog;
do $upgrade$
declare
  fn record;
  ddl text;
  guard text := 'AND LOWER(COALESCE(order_row.payment_method, '''')) IN (''mixed'', ''split'')';
  cash_only text := 'AND LOWER(COALESCE(order_row.payment_method, '''')) = ''cash''';
  subtotal text := 'SUM(order_row.total_amount)';
  seen integer := 0;
begin
  for fn in select p.oid,p.proowner,p.prosecdef,pg_get_functiondef(p.oid) as definition
    from pg_proc p where p.pronamespace='public'::regnamespace and p.proname in
    ('pos_cashier_shift_close','pos_cashier_shift_record_movement')
  loop
    if pg_get_userbyid(fn.proowner)<>current_user or not fn.prosecdef then raise exception 'Review owner'; end if;
    ddl := fn.definition;
    if strpos(ddl,guard)=0 or strpos(ddl,cash_only)=0 or strpos(ddl,subtotal)=0
      or strpos(ddl,'p_tenant_id bigint')=0 then raise exception 'Review shift function before upgrading'; end if;
    ddl := replace(ddl,guard,guard || $check$
      AND NOT EXISTS (
        SELECT 1 FROM nm_settlement.receipts r WHERE r.order_id=order_row.id
          AND r.tenant=v_shift.tenant_id::text AND r.company=v_shift.company_code
          AND r.cash+r.upi+r.card=order_row.total_amount
      )$check$);
    ddl := replace(ddl,cash_only,$filter$AND lower(order_row.payment_method) IN ('cash','mixed','split')$filter$);
    ddl := replace(ddl,subtotal,$sum$SUM(case when lower(order_row.payment_method)='cash'
      then order_row.total_amount else (select r.cash from nm_settlement.receipts r
        where r.order_id=order_row.id and r.tenant=v_shift.tenant_id::text
        and r.company=v_shift.company_code) end)$sum$);
    execute ddl;
    seen := seen+1;
  end loop;
  if seen<>2 then raise exception 'Expected two shift functions'; end if;
end $upgrade$;
commit;

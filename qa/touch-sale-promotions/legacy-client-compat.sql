-- Keep existing cashier clients working until the combo-aware panel is released.
BEGIN;
DO $patch$
DECLARE ddl text; old text:='v_candidates:=v_candidates||nm_settlement.pos_combo_candidates(v_tenant_id,v_company_code,v_prepared_lines);';
BEGIN
  SELECT replace(pg_get_functiondef('nm_settlement.place_pos_order_v2(jsonb)'::regprocedure),chr(13),'') INTO ddl;
  IF md5(ddl)<>'d58771258f2d8621186707b0771bd83c'
    OR (length(ddl)-length(replace(ddl,old,'')))<>length(old) THEN RAISE EXCEPTION 'POS_COMBO_BASELINE_CHANGED'; END IF;
  ddl:=replace(ddl,old,'IF p_payload->''promotion''->>''kind''=''combo'' THEN
    '||old||' END IF;');
  EXECUTE ddl;
END $patch$;
NOTIFY pgrst,'reload schema';
COMMIT;

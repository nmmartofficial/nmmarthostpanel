-- Candidate. Requires the Touch Sale v2 checkout and combo_offers table.
BEGIN;
SET LOCAL lock_timeout='3s';
ALTER TABLE public.orders ADD COLUMN pos_combo_id bigint;
CREATE FUNCTION nm_settlement.pos_combo_candidates(t bigint,c text,lines jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE combo public.combo_offers; item jsonb; line jsonb; required jsonb; key text; qty numeric;
  available numeric; sets numeric; gross numeric; price numeric; discount numeric; allocated numeric;
  part numeric; total numeric; idx int; n int; discounts jsonb; result jsonb:='[]';
BEGIN
  FOR combo IN SELECT * FROM public.combo_offers WHERE tenant_id=t AND company_code=c AND is_active IS TRUE
    AND (starts_at IS NULL OR starts_at<=now()) AND (ends_at IS NULL OR ends_at>now()) ORDER BY id LOOP
    IF jsonb_typeof(combo.items) IS DISTINCT FROM 'array' OR combo.combo_price IS NULL
      OR combo.combo_price<=0 OR combo.combo_price<>round(combo.combo_price,2) THEN CONTINUE; END IF;
    IF jsonb_array_length(combo.items) NOT BETWEEN 2 AND 20 THEN CONTINUE; END IF;
    required:='{}'; sets:=NULL; gross:=0;
    FOR item IN SELECT value FROM jsonb_array_elements(combo.items) LOOP
      key:=item->>'product_id';
      IF coalesce(key,'') !~ '^[1-9][0-9]*$' OR coalesce(item->>'quantity','') !~ '^[1-9][0-9]{0,2}$'
        OR required ? key THEN required:='{}'; EXIT; END IF;
      qty:=(item->>'quantity')::numeric;
      SELECT value INTO line FROM jsonb_array_elements(lines) WHERE value->>'product_id'=key LIMIT 1;
      IF NOT FOUND THEN required:='{}'; EXIT; END IF;
      available:=(line->>'quantity')::numeric;
      IF available IS NULL OR available<qty THEN required:='{}'; EXIT; END IF;
      required:=required||jsonb_build_object(key,qty);
      sets:=least(coalesce(sets,floor(available/qty)),floor(available/qty));
      gross:=gross+(line->>'gross')::numeric/available*qty;
    END LOOP;
    IF required='{}' OR sets IS NULL THEN CONTINUE; END IF;
    discount:=round((gross-combo.combo_price)*sets,2);
    IF discount<=0 THEN CONTINUE; END IF;
    SELECT sum((value->>'gross')::numeric),count(*) INTO total,n FROM jsonb_array_elements(lines)
      WHERE required ? (value->>'product_id');
    IF total IS NULL OR total<=0 THEN CONTINUE; END IF;
    allocated:=0; idx:=0; discounts:='{}';
    FOR line IN SELECT value FROM jsonb_array_elements(lines) WITH ORDINALITY x(value,ord)
      WHERE required ? (value->>'product_id') ORDER BY ord LOOP
      idx:=idx+1;
      part:=CASE WHEN idx=n THEN round(discount-allocated,2)
        ELSE round(discount*(line->>'gross')::numeric/total,2) END;
      part:=least((line->>'gross')::numeric,greatest(0,part));
      allocated:=allocated+part;
      discounts:=discounts||jsonb_build_object(line->>'product_id',part);
    END LOOP;
    IF allocated>0 THEN result:=result||jsonb_build_array(jsonb_build_object(
      'kind','combo','id',combo.id::text,'discount_amount',allocated,'item_discounts',discounts)); END IF;
  END LOOP;
  RETURN result;
END $$;
REVOKE ALL ON FUNCTION nm_settlement.pos_combo_candidates(bigint,text,jsonb) FROM public,anon,authenticated;
DO $patch$
DECLARE ddl text; anchor text; replacement text;
BEGIN
  SELECT replace(pg_get_functiondef('nm_settlement.place_pos_order_v2(jsonb)'::regprocedure),chr(13),'') INTO ddl;
  IF md5(ddl)<>'780f2ef6f1bfe1390eaf87d3c5f64236' THEN RAISE EXCEPTION 'POS_COMBO_BASELINE_CHANGED'; END IF;
  anchor:='  SELECT candidate';
  IF (length(ddl)-length(replace(ddl,anchor,'')))<>length(anchor) THEN RAISE EXCEPTION 'POS_COMBO_PATCH_MISMATCH'; END IF;
  ddl:=replace(ddl,anchor,'  v_candidates:=v_candidates||nm_settlement.pos_combo_candidates(v_tenant_id,v_company_code,v_prepared_lines);
  SELECT candidate');
  anchor:='  INSERT INTO public.order_items (';
  IF (length(ddl)-length(replace(ddl,anchor,'')))<>length(anchor) THEN RAISE EXCEPTION 'POS_COMBO_PATCH_MISMATCH'; END IF;
  replacement:='  IF v_best_promotion->>''kind''=''combo'' THEN
    UPDATE public.orders SET pos_combo_id=(v_best_promotion->>''id'')::bigint WHERE id=v_order_id;
  END IF;
';
  ddl:=replace(ddl,anchor,replacement||anchor);
  EXECUTE ddl;
END $patch$;
NOTIFY pgrst,'reload schema';
COMMIT;

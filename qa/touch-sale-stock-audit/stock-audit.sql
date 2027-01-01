-- Candidate only. Apply after the Touch Sale return and checkout migrations.
BEGIN;
SET LOCAL lock_timeout='3s';
CREATE TABLE nm_settlement.pos_return_dispositions (
  return_item_id bigint PRIMARY KEY REFERENCES public.pos_return_items(id),
  tenant_id bigint NOT NULL, company_code text NOT NULL, return_id bigint NOT NULL REFERENCES public.pos_returns(id),
  product_id bigint NOT NULL, quantity numeric NOT NULL CHECK(quantity>0),
  disposition text NOT NULL CHECK(disposition IN ('sellable','damaged','discard')),
  actor bigint NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE nm_settlement.pos_return_dispositions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON nm_settlement.pos_return_dispositions FROM public,anon,authenticated;

CREATE FUNCTION public.pos_counter_return_disposition_save(p_tenant_id bigint,p_company_code text,
  p_order_id bigint,p_lines jsonb,p_reason text,p_request uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a bigint:=nm_settlement.counter_return_actor(p_tenant_id,p_company_code);
  normalized jsonb; result jsonb; rid bigint; line jsonb; item public.pos_return_items; prior text;
BEGIN
  IF jsonb_typeof(p_lines) IS DISTINCT FROM 'array' OR jsonb_array_length(p_lines) NOT BETWEEN 1 AND 100
    OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_lines) x WHERE coalesce(x->>'disposition','') NOT IN ('sellable','damaged','discard')
      OR (p_reason='Damaged item' AND x->>'disposition'='sellable'))
    THEN RAISE EXCEPTION 'POS_DISPOSITION_INVALID'; END IF;
  PERFORM 1 FROM public.orders WHERE id=p_order_id AND tenant_id=p_tenant_id AND company_code=p_company_code FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'POS_RETURN_BILL_UNAVAILABLE'; END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object('id',x->>'id','qty',x->>'qty',
    'restock',x->>'disposition'='sellable') ORDER BY ord),'[]') INTO normalized
    FROM jsonb_array_elements(p_lines) WITH ORDINALITY j(x,ord);
  IF EXISTS(SELECT 1 FROM public.pos_returns WHERE idempotency_key=p_request) AND NOT EXISTS(
    SELECT 1 FROM public.pos_returns r JOIN nm_settlement.pos_return_dispositions d ON d.return_id=r.id
    WHERE r.idempotency_key=p_request AND r.order_id=p_order_id AND d.tenant_id=p_tenant_id
      AND d.company_code=p_company_code AND d.actor=a)
    THEN RAISE EXCEPTION 'POS_RETURN_REQUEST_CONFLICT'; END IF;
  result:=public.pos_counter_return_save(p_tenant_id,p_company_code,p_order_id,normalized,p_reason,p_request);
  rid:=(result->>'id')::bigint;
  FOR line IN SELECT value FROM jsonb_array_elements(p_lines) LOOP
    SELECT * INTO STRICT item FROM public.pos_return_items WHERE return_id=rid AND order_item_id=(line->>'id')::bigint;
    SELECT disposition INTO prior FROM nm_settlement.pos_return_dispositions WHERE return_item_id=item.id;
    IF FOUND THEN
      IF prior IS DISTINCT FROM line->>'disposition' THEN RAISE EXCEPTION 'POS_RETURN_REQUEST_CONFLICT'; END IF;
    ELSE
      INSERT INTO nm_settlement.pos_return_dispositions(return_item_id,tenant_id,company_code,return_id,product_id,quantity,disposition,actor)
        VALUES(item.id,p_tenant_id,p_company_code,rid,item.product_id,item.quantity,line->>'disposition',a);
    END IF;
  END LOOP;
  RETURN result;
END $$;

CREATE FUNCTION public.pos_counter_stock_audit(p_tenant_id bigint,p_company_code text,p_from date,p_to date,
  p_before timestamptz DEFAULT NULL,p_before_key text DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM nm_settlement.counter_return_actor(p_tenant_id,p_company_code);
  IF p_from IS NULL OR p_to IS NULL OR p_from>p_to OR p_to-p_from>366
    OR (p_before IS NULL)<>(p_before_key IS NULL) THEN RAISE EXCEPTION 'POS_STOCK_AUDIT_FILTER'; END IF;
  RETURN coalesce((SELECT jsonb_agg(to_jsonb(q) ORDER BY q.at DESC,q.key DESC) FROM (
    SELECT * FROM (
      SELECT 'L:'||l.id::text key,l.created_at at,l.product_id,l.change_type kind,l.change_qty quantity,
        l.old_stock,l.new_stock,l.reference_id,
        CASE WHEN l.old_stock IS NULL OR l.new_stock IS NULL OR l.change_qty IS NULL THEN 'Incomplete'
          WHEN l.old_stock+l.change_qty=l.new_stock THEN 'Matched' ELSE 'Mismatch' END status
      FROM public.inventory_logs l WHERE l.tenant_id=p_tenant_id AND l.company_code=p_company_code
        AND ((l.change_type='sale' AND EXISTS(SELECT 1 FROM public.orders o WHERE o.id=l.reference_id
          AND o.tenant_id=p_tenant_id AND o.company_code=p_company_code AND o.order_type='pos_counter'))
          OR (l.change_type='pos_return' AND EXISTS(SELECT 1 FROM public.pos_returns r JOIN public.orders o ON o.id=r.order_id
            WHERE r.id=l.reference_id AND o.tenant_id=p_tenant_id AND o.company_code=p_company_code AND o.order_type='pos_counter')))
      UNION ALL
      SELECT 'D:'||d.return_item_id::text,d.created_at,d.product_id,d.disposition,d.quantity,
        NULL::numeric,NULL::numeric,d.return_id,'Non-sellable'
      FROM nm_settlement.pos_return_dispositions d WHERE d.tenant_id=p_tenant_id AND d.company_code=p_company_code
        AND d.disposition IN ('damaged','discard')
    ) events WHERE at >= (p_from::timestamp AT TIME ZONE 'Asia/Kolkata')
      AND at < ((p_to+1)::timestamp AT TIME ZONE 'Asia/Kolkata')
      AND (p_before IS NULL OR (at,key)<(p_before,p_before_key))
    ORDER BY at DESC,key DESC LIMIT 101
  ) q),'[]'::jsonb);
END $$;
REVOKE ALL ON FUNCTION public.pos_counter_return_disposition_save(bigint,text,bigint,jsonb,text,uuid),
  public.pos_counter_stock_audit(bigint,text,date,date,timestamptz,text) FROM public,anon;
GRANT EXECUTE ON FUNCTION public.pos_counter_return_disposition_save(bigint,text,bigint,jsonb,text,uuid),
  public.pos_counter_stock_audit(bigint,text,date,date,timestamptz,text) TO authenticated;

-- Verify each newly sold SKU has exactly the recorded stock movement before commit.
DO $patch$
DECLARE ddl text; anchor text:='  RETURN v_order_id;';
BEGIN
  SELECT replace(pg_get_functiondef('nm_settlement.place_pos_order_v2(jsonb)'::regprocedure),chr(13),'') INTO ddl;
  IF md5(ddl)<>'506e76a2087fcf9d332bc07367341590'
    OR (length(ddl)-length(replace(ddl,anchor,'')))<>length(anchor) THEN RAISE EXCEPTION 'POS_STOCK_BASELINE_CHANGED'; END IF;
  ddl:=replace(ddl,anchor,$body$  IF EXISTS(
    SELECT 1 FROM public.order_items i JOIN public.products p ON p.id=i.product_id
      AND p.tenant_id=v_tenant_id AND p.company_code=v_company_code
    WHERE i.order_id=v_order_id AND i.tenant_id=v_tenant_id AND i.company_code=v_company_code
      AND NOT EXISTS(SELECT 1 FROM public.inventory_logs l WHERE l.tenant_id=v_tenant_id
        AND l.company_code=v_company_code AND l.reference_id=v_order_id AND l.product_id=i.product_id
        AND l.change_type='sale' AND l.change_qty=-coalesce(i.quantity,i.qty)
        AND l.old_stock+l.change_qty=l.new_stock AND l.new_stock=p.stock)
  ) OR EXISTS(SELECT 1 FROM public.order_items i WHERE i.order_id=v_order_id AND i.tenant_id=v_tenant_id
    AND i.company_code=v_company_code AND NOT EXISTS(SELECT 1 FROM public.products p WHERE p.id=i.product_id
      AND p.tenant_id=v_tenant_id AND p.company_code=v_company_code))
    THEN RAISE EXCEPTION 'POS_STOCK_MOVEMENT_MISMATCH'; END IF;
  RETURN v_order_id;$body$);
  EXECUTE ddl;
END $patch$;
NOTIFY pgrst,'reload schema';
COMMIT;

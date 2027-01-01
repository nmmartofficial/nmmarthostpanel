-- Candidate only. Install after partial-credit.sql in an isolated database.
-- References are cashier-entered records, not provider settlement confirmation.
BEGIN;
SET LOCAL lock_timeout='3s';
CREATE TABLE nm_settlement.manual_payment_references (
  tenant_id bigint NOT NULL, company_code text NOT NULL, order_id bigint NOT NULL REFERENCES public.orders(id),
  method text NOT NULL CHECK(method IN ('upi','card')), reference text NOT NULL CHECK(length(reference) BETWEEN 1 AND 100),
  actor bigint NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,company_code,order_id,method)
);
ALTER TABLE nm_settlement.manual_payment_references ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON nm_settlement.manual_payment_references FROM public,anon,authenticated;
CREATE FUNCTION public.pos_checkout_with_references_once(p_payload jsonb) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE h jsonb:=p_payload->'order_header'; p jsonb:=p_payload->'payment'; refs jsonb:=p->'references';
  t bigint:=nullif(h->>'tenant_id','')::bigint; c text:=h->>'company_code'; a bigint:=nm_settlement.cashier(t,c);
  u numeric; card numeric; method text; ref text; saved bigint;
BEGIN
  IF a IS DISTINCT FROM nullif(h->>'cashier_admin_user_id','')::bigint OR jsonb_typeof(refs) IS DISTINCT FROM 'object'
    THEN RAISE EXCEPTION 'POS_REFERENCE_INVALID'; END IF;
  u:=(p#>>'{tenders,upi}')::numeric; card:=(p#>>'{tenders,card}')::numeric;
  IF u IS NULL OR card IS NULL OR u<0 OR card<0 OR u<>round(u,2) OR card<>round(card,2)
    OR (refs-'upi'-'card')<>'{}'::jsonb
    THEN RAISE EXCEPTION 'POS_REFERENCE_INVALID'; END IF;
  FOREACH method IN ARRAY ARRAY['upi','card'] LOOP
    ref:=btrim(refs->>method);
    IF (CASE WHEN method='upi' THEN u ELSE card END)>0 THEN
      IF ref IS NULL OR length(ref) NOT BETWEEN 1 AND 100 OR ref ~ '[[:cntrl:]]'
        THEN RAISE EXCEPTION 'POS_REFERENCE_INVALID'; END IF;
    ELSIF nullif(ref,'') IS NOT NULL THEN RAISE EXCEPTION 'POS_REFERENCE_INVALID'; END IF;
  END LOOP;
  IF h->>'payment_method'='credit' AND (p->>'amount')::numeric>0 THEN
    saved:=public.pos_credit_partial_checkout_once(p_payload);
  ELSIF h->>'payment_method'='credit' THEN
    saved:=public.pos_credit_checkout_once(p_payload);
  ELSE
    saved:=public.pos_checkout_once(p_payload);
  END IF;
  FOREACH method IN ARRAY ARRAY['upi','card'] LOOP
    IF (CASE WHEN method='upi' THEN u ELSE card END)>0 THEN
      INSERT INTO nm_settlement.manual_payment_references(tenant_id,company_code,order_id,method,reference,actor)
        VALUES(t,c,saved,method,btrim(refs->>method),a) ON CONFLICT DO NOTHING;
    END IF;
  END LOOP;
  RETURN saved;
END $$;
REVOKE ALL ON FUNCTION public.pos_checkout_with_references_once(jsonb) FROM public,anon;
GRANT EXECUTE ON FUNCTION public.pos_checkout_with_references_once(jsonb) TO authenticated;
CREATE FUNCTION public.pos_checkout_references(p_tenant_id bigint,p_company_code text,p_order_id bigint) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE own_only bigint:=nm_settlement.pos_bill_reader(p_tenant_id,p_company_code);
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.orders o WHERE o.id=p_order_id AND o.tenant_id=p_tenant_id
    AND o.company_code=p_company_code AND o.order_type='pos_counter'
    AND (own_only IS NULL OR o.cashier_admin_user_id=own_only)) THEN
    RAISE EXCEPTION 'POS_REFERENCE_NOT_AUTHORIZED' USING errcode='42501';
  END IF;
  RETURN (SELECT coalesce(jsonb_object_agg(method,reference),'{}'::jsonb)
    FROM nm_settlement.manual_payment_references WHERE tenant_id=p_tenant_id
      AND company_code=p_company_code AND order_id=p_order_id);
END $$;
REVOKE ALL ON FUNCTION public.pos_checkout_references(bigint,text,bigint) FROM public,anon;
GRANT EXECUTE ON FUNCTION public.pos_checkout_references(bigint,text,bigint) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;

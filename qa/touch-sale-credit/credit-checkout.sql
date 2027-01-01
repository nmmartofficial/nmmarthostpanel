-- STAGING ONLY. Apply after credit-ledger.sql in an isolated test database.
-- The exact existing checkout definition is checked before modifying its credit path.
BEGIN;
CREATE TABLE nm_credit.checkout_requests (
  tenant_id bigint NOT NULL, company_code text NOT NULL, request_id uuid NOT NULL,
  actor bigint NOT NULL, digest bytea NOT NULL, order_id bigint,
  PRIMARY KEY(tenant_id,company_code,request_id)
);
ALTER TABLE nm_credit.checkout_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON nm_credit.checkout_requests FROM public,anon,authenticated;

DO $patch$
DECLARE ddl text; old text; changed text;
BEGIN
  SELECT pg_get_functiondef('nm_settlement.place_pos_order_v2(jsonb)'::regprocedure) INTO ddl;
  ddl:=replace(ddl,chr(13),'');
  IF md5(ddl)<>'d008ebfcb7f0c23f35956bbde985a7c9' THEN
    RAISE EXCEPTION 'CREDIT_CHECKOUT_BASELINE_CHANGED';
  END IF;
  old:='IF v_payment_amount IS NULL OR v_payment_amount < v_expected_total THEN';
  IF strpos(ddl,old)=0 THEN RAISE EXCEPTION 'CREDIT_PATCH_MISMATCH'; END IF;
  changed:=replace(ddl,old,'IF (v_payment_method <> ''credit'' AND (v_payment_amount IS NULL OR v_payment_amount < v_expected_total))
    OR (v_payment_method = ''credit'' AND v_payment_amount IS DISTINCT FROM 0::numeric) THEN');
  old:='    v_payment_method,
    ''paid'',
    COALESCE(NULLIF(v_header->>''order_status'', ''''), ''delivered''),';
  IF strpos(changed,old)=0 THEN RAISE EXCEPTION 'CREDIT_PATCH_MISMATCH'; END IF;
  changed:=replace(changed,old,'    v_payment_method,
    CASE WHEN v_payment_method=''credit'' THEN ''credit'' ELSE ''paid'' END,
    COALESCE(NULLIF(v_header->>''order_status'', ''''), ''delivered''),');
  old:='  INSERT INTO public.payment_transactions (tenant_id,company_code,order_id,transaction_id,method,amount,status,admin_user_id)
  VALUES (v_tenant_id,v_company_code,v_order_id,p_payload->>''transaction_id'',v_payment_method,v_payment_amount,''success'',v_admin.id);';
  IF strpos(changed,old)=0 THEN RAISE EXCEPTION 'CREDIT_PATCH_MISMATCH'; END IF;
  changed:=replace(changed,old,'  IF v_payment_method=''credit'' THEN
    PERFORM nm_credit.post_sale(v_tenant_id,v_company_code,v_order_id);
  ELSE
'||old||'
  END IF;');
  EXECUTE changed;
END $patch$;

CREATE FUNCTION public.pos_credit_checkout_once(p_payload jsonb) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE h jsonb:=p_payload->'order_header'; p jsonb:=p_payload->'payment';
  t bigint:=nullif(h->>'tenant_id','')::bigint; c text:=h->>'company_code';
  a bigint:=nm_settlement.cashier(t,c); k uuid; d bytea; r nm_credit.checkout_requests%ROWTYPE;
  sid bigint; saved bigint;
BEGIN
  IF h->>'payment_method' IS DISTINCT FROM 'credit' OR p->>'method' IS DISTINCT FROM 'credit'
    OR h->>'order_type' IS DISTINCT FROM 'pos_counter' OR h->>'user_id' IS NULL
    OR h->>'order_status' IS DISTINCT FROM 'delivered'
    OR a IS DISTINCT FROM nullif(h->>'cashier_admin_user_id','')::bigint
    OR (p->>'amount')::numeric IS DISTINCT FROM 0::numeric
    OR (p->>'received')::numeric IS DISTINCT FROM 0::numeric
    OR (p->>'change')::numeric IS DISTINCT FROM 0::numeric
    OR coalesce(p->'tenders','{}'::jsonb)<>'{}'::jsonb
    OR coalesce(p_payload->>'transaction_id','') !~ '^cr2_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    THEN RAISE EXCEPTION 'CREDIT_INVALID_CHECKOUT'; END IF;
  k:=substring(p_payload->>'transaction_id' from 5)::uuid;
  d:=pg_catalog.sha256(pg_catalog.convert_to(p_payload::text,'UTF8'));
  INSERT INTO nm_credit.checkout_requests VALUES(t,c,k,a,d,NULL) ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN
    SELECT * INTO STRICT r FROM nm_credit.checkout_requests WHERE tenant_id=t AND company_code=c AND request_id=k;
    IF r.actor<>a OR r.digest<>d OR r.order_id IS NULL THEN RAISE EXCEPTION 'CREDIT_REQUEST_MISMATCH'; END IF;
    RETURN r.order_id;
  END IF;
  SELECT id INTO STRICT sid FROM public.pos_cashier_shifts WHERE tenant_id=t AND company_code=c
    AND admin_user_id=a AND status='open' FOR UPDATE;
  saved:=nm_settlement.place_pos_order_v2(p_payload);
  UPDATE public.orders SET cashier_shift_id=sid,transaction_id=p_payload->>'transaction_id'
    WHERE id=saved AND tenant_id=t AND company_code=c AND cashier_admin_user_id=a
      AND payment_method='credit' AND payment_status='credit' AND order_status='delivered';
  IF NOT FOUND THEN RAISE EXCEPTION 'CREDIT_ORDER_MISMATCH'; END IF;
  UPDATE nm_credit.checkout_requests SET order_id=saved WHERE tenant_id=t AND company_code=c AND request_id=k;
  RETURN saved;
END $$;
REVOKE ALL ON FUNCTION public.pos_credit_checkout_once(jsonb) FROM public,anon;
GRANT EXECUTE ON FUNCTION public.pos_credit_checkout_once(jsonb) TO authenticated;
COMMIT;

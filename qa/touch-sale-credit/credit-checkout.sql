-- STAGING ONLY. Apply after credit-ledger.sql in an isolated test database.
-- The exact existing checkout definition is checked before modifying its credit path.
BEGIN;
DO $patch$
DECLARE ddl text; old text; changed text; baseline text;
BEGIN
  SELECT pg_get_functiondef('nm_settlement.place_pos_order_v2(jsonb)'::regprocedure) INTO ddl;
  ddl:=replace(ddl,chr(13),'');
  -- The bill snapshot migration adds two columns and a product join.
  -- Reverse those exact additions for the baseline check only.
  baseline:=replace(replace(ddl,$a$    hsn_code_snapshot,
    total,
    pos_mrp,
    pos_barcode
  )
  SELECT$a$,$b$    hsn_code_snapshot,
    total
  )
  SELECT$b$),$a$    line->>'hsn_code',
    (line->>'total')::NUMERIC,
    product.mrp,
    product.barcode
  FROM jsonb_array_elements(v_prepared_lines) AS lines(line)
  JOIN public.products product ON product.id=(line->>'product_id')::bigint
    AND product.tenant_id=v_tenant_id AND product.company_code=v_company_code;$a$,$b$    line->>'hsn_code',
    (line->>'total')::NUMERIC
  FROM jsonb_array_elements(v_prepared_lines) AS lines(line);$b$);
  IF md5(baseline)<>'d008ebfcb7f0c23f35956bbde985a7c9' THEN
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
  a bigint:=nm_settlement.cashier(t,c); k text:=p_payload->>'transaction_id'; d bytea; r nm_settlement.receipts%ROWTYPE;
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
    OR NOT coalesce(nm_settlement.key_ok(k),false)
    THEN RAISE EXCEPTION 'CREDIT_INVALID_CHECKOUT'; END IF;
  d:=pg_catalog.sha256(pg_catalog.convert_to(p_payload::text,'UTF8'));
  INSERT INTO nm_settlement.receipts(tenant,company,request_id,actor,request_digest,cash,upi,card,cashier_admin_user_id)
    VALUES(t::text,c,k,auth.uid(),d,0,0,0,a) ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN
    SELECT * INTO STRICT r FROM nm_settlement.receipts WHERE tenant=t::text AND company=c AND request_id=k;
    IF r.actor IS DISTINCT FROM auth.uid() OR r.cashier_admin_user_id IS DISTINCT FROM a
      OR r.request_digest IS DISTINCT FROM d OR r.abandoned OR r.order_id IS NULL
      THEN RAISE EXCEPTION 'CREDIT_REQUEST_MISMATCH'; END IF;
    RETURN r.order_id;
  END IF;
  SELECT id INTO STRICT sid FROM public.pos_cashier_shifts WHERE tenant_id=t AND company_code=c
    AND admin_user_id=a AND status='open' FOR UPDATE;
  saved:=nm_settlement.place_pos_order_v2(p_payload);
  UPDATE public.orders SET cashier_shift_id=sid,transaction_id=p_payload->>'transaction_id'
    WHERE id=saved AND tenant_id=t AND company_code=c AND cashier_admin_user_id=a
      AND payment_method='credit' AND payment_status='credit' AND order_status='delivered';
  IF NOT FOUND THEN RAISE EXCEPTION 'CREDIT_ORDER_MISMATCH'; END IF;
  UPDATE nm_settlement.receipts SET order_id=saved WHERE tenant=t::text AND company=c AND request_id=k;
  RETURN saved;
END $$;
REVOKE ALL ON FUNCTION public.pos_credit_checkout_once(jsonb) FROM public,anon;
GRANT EXECUTE ON FUNCTION public.pos_credit_checkout_once(jsonb) TO authenticated;
CREATE FUNCTION public.pos_credit_quote(p_tenant_id bigint,p_company_code text,p_customer_id bigint)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM nm_settlement.cashier(p_tenant_id,p_company_code);
  RETURN (SELECT jsonb_build_object('limit',a.credit_limit,'outstanding',a.outstanding,
    'available',a.credit_limit-a.outstanding) FROM nm_credit.accounts a
    JOIN public.users u ON u.id=a.customer_id AND u.tenant_id=a.tenant_id AND u.company_code=a.company_code
    WHERE a.tenant_id=p_tenant_id AND a.company_code=p_company_code AND a.customer_id=p_customer_id
      AND u.is_active IS TRUE);
END $$;
REVOKE ALL ON FUNCTION public.pos_credit_quote(bigint,text,bigint) FROM public,anon;
GRANT EXECUTE ON FUNCTION public.pos_credit_quote(bigint,text,bigint) TO authenticated;

-- Extend the reviewed saved-bill readers only for credit sales with a ledger event.
DO $bills$
DECLARE fn regprocedure; ddl text; old text;
BEGIN
  FOREACH fn IN ARRAY ARRAY['public.pos_saved_bills(bigint,text,date,date,text,bigint)'::regprocedure,
    'public.pos_saved_bill_invoice(bigint,text,bigint)'::regprocedure] LOOP
    SELECT pg_get_functiondef(fn) INTO ddl;
    old:='o.payment_status=''paid''';
    IF strpos(ddl,old)=0 THEN RAISE EXCEPTION 'CREDIT_BILL_BASELINE_CHANGED'; END IF;
    ddl:=replace(ddl,old,$expr$(o.payment_status='paid' OR (o.payment_status='credit' AND EXISTS
      (SELECT 1 FROM nm_credit.events e WHERE e.tenant_id=o.tenant_id AND e.company_code=o.company_code
       AND e.order_id=o.id AND e.kind='sale')))$expr$);
    EXECUTE ddl;
  END LOOP;
END $bills$;
COMMIT;

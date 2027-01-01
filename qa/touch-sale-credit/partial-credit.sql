-- Candidate only. Apply after credit-checkout.sql in an isolated database.
-- No historical bills or balances are backfilled.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';

CREATE FUNCTION nm_credit.post_partial_sale(t bigint,c text,order_key bigint,received numeric)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a bigint:=nm_settlement.cashier(t,c); o public.orders%ROWTYPE;
  acct nm_credit.accounts%ROWTYPE; debt numeric;
BEGIN
  SELECT * INTO STRICT o FROM public.orders WHERE id=order_key AND tenant_id=t AND company_code=c FOR UPDATE;
  IF o.order_type<>'pos_counter' OR o.payment_method<>'credit' OR o.payment_status<>'credit'
    OR o.cashier_admin_user_id IS DISTINCT FROM a OR o.user_id IS NULL
    OR received IS NULL OR received<=0 OR received>=o.total_amount OR received<>round(received,2)
    OR NOT EXISTS(SELECT 1 FROM public.users u WHERE u.id=o.user_id AND u.tenant_id=t
      AND u.company_code=c AND u.is_active IS TRUE)
    THEN RAISE EXCEPTION 'CREDIT_INVALID_SALE'; END IF;
  debt:=o.total_amount-received;
  SELECT * INTO acct FROM nm_credit.accounts WHERE tenant_id=t AND company_code=c
    AND customer_id=o.user_id FOR UPDATE;
  IF NOT FOUND OR acct.outstanding+debt>acct.credit_limit THEN RAISE EXCEPTION 'CREDIT_LIMIT_EXCEEDED'; END IF;
  UPDATE nm_credit.accounts SET outstanding=outstanding+debt
    WHERE tenant_id=t AND company_code=c AND customer_id=o.user_id RETURNING * INTO acct;
  INSERT INTO nm_credit.events(tenant_id,company_code,customer_id,kind,amount,balance_after,limit_after,actor,order_id,reason)
    VALUES(t,c,o.user_id,'sale',debt,acct.outstanding,acct.credit_limit,a,order_key,'Partial credit sale');
END $$;
REVOKE ALL ON FUNCTION nm_credit.post_partial_sale(bigint,text,bigint,numeric) FROM public,anon,authenticated;

DO $patch$
DECLARE ddl text; old text; replacement text;
BEGIN
  SELECT replace(pg_get_functiondef('nm_settlement.place_pos_order_v2(jsonb)'::regprocedure),chr(13),'') INTO ddl;
  IF md5(ddl)<>'691e2b7a70a9d2d6e562db3d84732d78' THEN
    RAISE EXCEPTION 'PARTIAL_CREDIT_BASELINE_CHANGED';
  END IF;
  old:='OR (v_payment_method = ''credit'' AND v_payment_amount IS DISTINCT FROM 0::numeric)';
  IF strpos(ddl,old)=0 THEN RAISE EXCEPTION 'PARTIAL_CREDIT_PATCH_MISMATCH'; END IF;
  ddl:=replace(ddl,old,'OR (v_payment_method = ''credit'' AND (v_payment_amount IS NULL OR v_payment_amount<0 OR v_payment_amount>=v_expected_total))');
  old:='    PERFORM nm_credit.post_sale(v_tenant_id,v_company_code,v_order_id);';
  IF strpos(ddl,old)=0 THEN RAISE EXCEPTION 'PARTIAL_CREDIT_PATCH_MISMATCH'; END IF;
  replacement:='    IF v_payment_amount=0 THEN
      PERFORM nm_credit.post_sale(v_tenant_id,v_company_code,v_order_id);
    ELSE
      PERFORM nm_credit.post_partial_sale(v_tenant_id,v_company_code,v_order_id,v_payment_amount);
      INSERT INTO public.payment_transactions (tenant_id,company_code,order_id,transaction_id,method,amount,status,admin_user_id)
      VALUES (v_tenant_id,v_company_code,v_order_id,p_payload->>''transaction_id'',
        p_payload->''payment''->>''settlement_method'',v_payment_amount,''success'',v_admin.id);
    END IF;';
  ddl:=replace(ddl,old,replacement);
  EXECUTE ddl;
END $patch$;

CREATE FUNCTION public.pos_credit_partial_checkout_once(p_payload jsonb) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE h jsonb:=p_payload->'order_header'; p jsonb:=p_payload->'payment'; z jsonb:=p->'tenders';
  t bigint:=nullif(h->>'tenant_id','')::bigint; c text:=h->>'company_code';
  a bigint:=nm_settlement.cashier(t,c); k text:=p_payload->>'transaction_id'; d bytea;
  r nm_settlement.receipts%ROWTYPE; sid bigint; saved bigint;
  x numeric; y numeric; card numeric; received numeric; change_due numeric; paid numeric; due numeric; method text;
BEGIN
  IF h->>'payment_method' IS DISTINCT FROM 'credit' OR p->>'method' IS DISTINCT FROM 'credit'
    OR h->>'order_type' IS DISTINCT FROM 'pos_counter' OR h->>'order_status' IS DISTINCT FROM 'delivered'
    OR h->>'user_id' IS NULL OR a IS DISTINCT FROM nullif(h->>'cashier_admin_user_id','')::bigint
    OR NOT coalesce(nm_settlement.key_ok(k),false)
    OR NOT coalesce(z->>'cash' ~ '^[0-9]{1,12}(\.[0-9]{1,2})?$',false)
    OR NOT coalesce(z->>'upi' ~ '^[0-9]{1,12}(\.[0-9]{1,2})?$',false)
    OR NOT coalesce(z->>'card' ~ '^[0-9]{1,12}(\.[0-9]{1,2})?$',false)
    OR NOT coalesce(p->>'amount' ~ '^[0-9]{1,12}(\.[0-9]{1,2})?$',false)
    OR NOT coalesce(p->>'received' ~ '^[0-9]{1,12}(\.[0-9]{1,2})?$',false)
    OR NOT coalesce(p->>'change' ~ '^[0-9]{1,12}(\.[0-9]{1,2})?$',false)
    THEN RAISE EXCEPTION 'CREDIT_INVALID_CHECKOUT'; END IF;
  x:=(z->>'cash')::numeric; y:=(z->>'upi')::numeric; card:=(z->>'card')::numeric;
  paid:=(p->>'amount')::numeric; received:=(p->>'received')::numeric;
  change_due:=(p->>'change')::numeric; due:=(h->>'total_amount')::numeric;
  method:=CASE WHEN (x>0)::int+(y>0)::int+(card>0)::int>1 THEN 'mixed'
    WHEN y>0 THEN 'upi' WHEN card>0 THEN 'card' ELSE 'cash' END;
  IF NOT coalesce(paid>0 AND paid<due AND paid=x+y+card AND received-change_due=paid
    AND change_due>=0 AND received>=paid AND change_due<=received
    AND received=paid+change_due AND (change_due=0 OR x>0)
    AND p->>'settlement_method'=method AND (z-'cash'-'upi'-'card')='{}'::jsonb,false)
    THEN RAISE EXCEPTION 'CREDIT_INVALID_CHECKOUT'; END IF;
  d:=pg_catalog.sha256(pg_catalog.convert_to(p_payload::text,'UTF8'));
  INSERT INTO nm_settlement.receipts(tenant,company,request_id,actor,request_digest,cash,upi,card,cashier_admin_user_id)
    VALUES(t::text,c,k,auth.uid(),d,x,y,card,a) ON CONFLICT DO NOTHING;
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
  UPDATE public.orders SET cashier_shift_id=sid,transaction_id=k WHERE id=saved AND tenant_id=t
    AND company_code=c AND cashier_admin_user_id=a AND payment_method='credit'
    AND payment_status='credit' AND order_status='delivered' AND total_amount=due;
  IF NOT FOUND THEN RAISE EXCEPTION 'CREDIT_ORDER_MISMATCH'; END IF;
  UPDATE nm_settlement.receipts SET order_id=saved,cash_tendered=x+change_due,cash_change=change_due
    WHERE tenant=t::text AND company=c AND request_id=k;
  RETURN saved;
END $$;
REVOKE ALL ON FUNCTION public.pos_credit_partial_checkout_once(jsonb) FROM public,anon;
GRANT EXECUTE ON FUNCTION public.pos_credit_partial_checkout_once(jsonb) TO authenticated;
-- Advertise support only once the server-side operation is installed.
DO $quote$
DECLARE ddl text; old text;
BEGIN
  SELECT pg_get_functiondef('public.pos_credit_quote(bigint,text,bigint)'::regprocedure) INTO ddl;
  old:='''available'',a.credit_limit-a.outstanding';
  IF strpos(ddl,old)=0 THEN RAISE EXCEPTION 'PARTIAL_CREDIT_QUOTE_MISMATCH'; END IF;
  EXECUTE replace(ddl,old,'''partial_supported'',true,''available'',a.credit_limit-a.outstanding');
END $quote$;
NOTIFY pgrst,'reload schema';
COMMIT;

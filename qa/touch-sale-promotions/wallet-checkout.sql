-- Requires the Touch Sale checkout, credit-tender and payment-reference migrations.
-- Wallet-only settlement. Refunds of wallet-funded bills require separate reversal support.
BEGIN;
SET LOCAL lock_timeout='3s';
ALTER TABLE nm_settlement.receipts ADD COLUMN wallet numeric(16,2) NOT NULL DEFAULT 0 CHECK(wallet>=0);
CREATE FUNCTION public.pos_wallet_quote(p_tenant_id bigint,p_company_code text,p_customer_id bigint)
RETURNS numeric LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE a bigint:=nm_settlement.cashier(p_tenant_id,p_company_code); balance numeric;
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.users WHERE id=p_customer_id AND tenant_id=p_tenant_id
    AND company_code=p_company_code AND is_active IS TRUE) THEN RAISE EXCEPTION 'POS_WALLET_CUSTOMER_REQUIRED'; END IF;
  SELECT w.balance INTO balance FROM public.wallet_master w WHERE w.tenant_id=p_tenant_id
    AND w.company_code=p_company_code AND w.user_id=p_customer_id AND w.is_active IS TRUE
    AND coalesce(w.wallet_type,'prepaid')='prepaid';
  RETURN coalesce(balance,0);
END $$;
CREATE FUNCTION public.pos_wallet_checkout_once(p_payload jsonb) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE h jsonb:=p_payload->'order_header'; p jsonb:=p_payload->'payment';
  t bigint:=nullif(h->>'tenant_id','')::bigint; c text:=h->>'company_code';
  a bigint:=nm_settlement.cashier(t,c); k text:=p_payload->>'transaction_id'; u uuid:=auth.uid();
  d bytea:=pg_catalog.sha256(pg_catalog.convert_to(p_payload::text,'UTF8'));
  r nm_settlement.receipts; w public.wallet_master; sid bigint; saved bigint; due numeric; customer bigint;
BEGIN
  IF a IS DISTINCT FROM nullif(h->>'cashier_admin_user_id','')::bigint
    OR h->>'order_type' IS DISTINCT FROM 'pos_counter' OR h->>'payment_method' IS DISTINCT FROM 'wallet'
    OR p->>'method' IS DISTINCT FROM 'wallet' OR NOT coalesce(nm_settlement.key_ok(k),false)
    OR NOT coalesce(p->>'amount' ~ '^[0-9]{1,12}([.][0-9]{1,2})?$',false)
    OR NOT coalesce(p->>'received' ~ '^[0-9]{1,12}([.][0-9]{1,2})?$',false)
    OR NOT coalesce(p->>'change' ~ '^0([.]0{1,2})?$',false)
    OR NOT coalesce(p#>>'{tenders,wallet}' ~ '^[0-9]{1,12}([.][0-9]{1,2})?$',false)
    OR coalesce((p#>>'{tenders,cash}')::numeric,0)<>0 OR coalesce((p#>>'{tenders,upi}')::numeric,0)<>0
    OR coalesce((p#>>'{tenders,card}')::numeric,0)<>0 OR coalesce((p#>>'{tenders,return_credit}')::numeric,0)<>0
    THEN RAISE EXCEPTION 'POS_WALLET_INVALID'; END IF;
  due:=(h->>'total_amount')::numeric; customer:=nullif(h->>'user_id','')::bigint;
  IF due IS NULL OR due<=0 OR due<>round(due,2) OR (p->>'amount')::numeric<>due
    OR (p->>'received')::numeric<>due OR (p#>>'{tenders,wallet}')::numeric<>due
    OR NOT EXISTS(SELECT 1 FROM public.users WHERE id=customer AND tenant_id=t AND company_code=c AND is_active IS TRUE)
    THEN RAISE EXCEPTION 'POS_WALLET_INVALID'; END IF;
  INSERT INTO nm_settlement.receipts(tenant,company,request_id,actor,request_digest,cash,upi,card,cashier_admin_user_id,wallet)
    VALUES(t::text,c,k,u,d,0,0,0,a,due) ON CONFLICT(tenant,company,request_id) DO NOTHING;
  IF NOT FOUND THEN
    SELECT * INTO r FROM nm_settlement.receipts WHERE tenant=t::text AND company=c AND request_id=k;
    IF r.actor IS DISTINCT FROM u OR r.cashier_admin_user_id IS DISTINCT FROM a OR r.request_digest IS DISTINCT FROM d
      OR r.abandoned OR r.order_id IS NULL THEN RAISE EXCEPTION 'POS_RETRY_REQUEST_MISMATCH'; END IF;
    RETURN r.order_id;
  END IF;
  SELECT id INTO STRICT sid FROM public.pos_cashier_shifts WHERE tenant_id=t AND company_code=c
    AND admin_user_id=a AND status='open' FOR UPDATE;
  SELECT * INTO w FROM public.wallet_master WHERE tenant_id=t AND company_code=c AND user_id=customer
    AND is_active IS TRUE AND coalesce(wallet_type,'prepaid')='prepaid' FOR UPDATE;
  IF NOT FOUND OR w.balance IS NULL OR w.balance<due THEN RAISE EXCEPTION 'POS_WALLET_INSUFFICIENT'; END IF;
  saved:=nm_settlement.place_pos_order_v2(p_payload);
  UPDATE public.orders SET cashier_shift_id=sid,transaction_id=k WHERE id=saved AND tenant_id=t AND company_code=c
    AND cashier_admin_user_id=a AND order_type='pos_counter' AND payment_status='paid' AND total_amount=due;
  IF NOT FOUND THEN RAISE EXCEPTION 'POS_RETRY_ORDER_MISMATCH'; END IF;
  UPDATE public.wallet_master SET balance=balance-due,updated_at=now() WHERE id=w.id;
  INSERT INTO public.wallet_transactions(tenant_id,company_code,wallet_id,user_id,amount,type,reason,reference_id,
    reference_number,opening_balance,closing_balance,narration,status,entry_type,currency,reference_type)
    VALUES(t,c,w.id,customer,due,'debit','pos_sale',saved,k,w.balance,w.balance-due,'Touch Sale wallet payment',
      'success','debit','INR','pos_sale');
  UPDATE nm_settlement.receipts SET order_id=saved WHERE tenant=t::text AND company=c AND request_id=k;
  RETURN saved;
END $$;
CREATE OR REPLACE FUNCTION nm_settlement.saved_bill_tenders(r nm_settlement.receipts)
RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT CASE WHEN r.order_id IS NOT NULL THEN jsonb_build_object('cash',r.cash,'upi',r.upi,'card',r.card,
    'cash_tendered',r.cash_tendered,'cash_change',r.cash_change,'return_credit',r.return_credit,'wallet',r.wallet) ELSE null END
$$;
REVOKE ALL ON FUNCTION public.pos_wallet_quote(bigint,text,bigint),public.pos_wallet_checkout_once(jsonb) FROM public,anon;
GRANT EXECUTE ON FUNCTION public.pos_wallet_quote(bigint,text,bigint),public.pos_wallet_checkout_once(jsonb) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;

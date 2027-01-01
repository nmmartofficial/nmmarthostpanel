-- Wallet-only returns go back to the original customer's wallet after manager claim.
BEGIN;
SET LOCAL lock_timeout='3s';
CREATE TABLE nm_settlement.wallet_refund_links (
  refund_id bigint PRIMARY KEY REFERENCES public.pos_refund_requests(id),
  wallet_transaction_id bigint NOT NULL REFERENCES public.wallet_transactions(id),
  actor bigint NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE nm_settlement.wallet_refund_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON nm_settlement.wallet_refund_links FROM public,anon,authenticated;
CREATE OR REPLACE FUNCTION nm_settlement.counter_return_method(b public.orders) RETURNS text
LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT CASE
  WHEN b.total_amount>0 AND r.cash=b.total_amount AND r.upi=0 AND r.card=0 AND r.return_credit=0 AND r.wallet=0 THEN 'cash'
  WHEN b.total_amount>0 AND r.upi=b.total_amount AND r.cash=0 AND r.card=0 AND r.return_credit=0 AND r.wallet=0 THEN 'upi'
  WHEN b.total_amount>0 AND r.card=b.total_amount AND r.cash=0 AND r.upi=0 AND r.return_credit=0 AND r.wallet=0 THEN 'card'
  WHEN b.total_amount>0 AND r.wallet=b.total_amount AND r.cash=0 AND r.upi=0 AND r.card=0 AND r.return_credit=0 THEN 'wallet'
 END FROM nm_settlement.receipts r WHERE r.order_id=b.id AND r.tenant=b.tenant_id::text AND r.company=b.company_code
$$;
REVOKE ALL ON FUNCTION nm_settlement.counter_return_method(public.orders) FROM public,anon,authenticated;
DO $patch$
DECLARE ddl text; anchor text;
BEGIN
  SELECT pg_get_functiondef('public.pos_refund_resolve(bigint,text,bigint,text,text)'::regprocedure) INTO ddl;
  anchor:=$a$IF f.payment_method NOT IN ('cash','upi','card') THEN RAISE EXCEPTION 'POS_REFUND_METHOD_UNSUPPORTED'; END IF;$a$;
  IF (length(ddl)-length(replace(ddl,anchor,'')))<>length(anchor) THEN RAISE EXCEPTION 'POS_WALLET_REFUND_BASELINE_CHANGED'; END IF;
  ddl:=replace(ddl,anchor,$b$IF f.payment_method NOT IN ('cash','upi','card','wallet')
    OR (f.payment_method='wallet' AND p_action='confirm') THEN RAISE EXCEPTION 'POS_REFUND_METHOD_UNSUPPORTED'; END IF;$b$);
  EXECUTE ddl;
END $patch$;
CREATE FUNCTION public.pos_wallet_refund(p_tenant_id bigint,p_company_code text,p_refund_id bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a bigint:=nm_settlement.counter_return_actor(p_tenant_id,p_company_code);
  f public.pos_refund_requests; bill public.orders; w public.wallet_master; tx bigint;
BEGIN
  SELECT q.* INTO f FROM public.pos_refund_requests q JOIN public.pos_returns r ON r.id=q.return_id
    JOIN public.orders o ON o.id=r.order_id WHERE q.id=p_refund_id AND o.tenant_id=p_tenant_id
    AND o.company_code=p_company_code AND o.order_type='pos_counter' FOR UPDATE OF q;
  IF NOT FOUND OR f.payment_method<>'wallet' THEN RAISE EXCEPTION 'POS_WALLET_REFUND_INVALID'; END IF;
  IF f.status='refunded' AND f.handled_by=a AND EXISTS(SELECT 1 FROM nm_settlement.wallet_refund_links WHERE refund_id=f.id)
    THEN RETURN jsonb_build_object('id',f.id::text,'status','refunded'); END IF;
  IF f.status<>'pending' OR f.handled_by IS DISTINCT FROM a THEN RAISE EXCEPTION 'POS_REFUND_CLAIM_REQUIRED'; END IF;
  SELECT o.* INTO STRICT bill FROM public.orders o JOIN public.pos_returns r ON r.order_id=o.id WHERE r.id=f.return_id;
  IF NOT EXISTS(SELECT 1 FROM public.users WHERE id=bill.user_id AND tenant_id=p_tenant_id
    AND company_code=p_company_code AND is_active IS TRUE) THEN RAISE EXCEPTION 'POS_WALLET_CUSTOMER_REQUIRED'; END IF;
  SELECT * INTO w FROM public.wallet_master WHERE tenant_id=p_tenant_id AND company_code=p_company_code
    AND user_id=bill.user_id AND is_active IS TRUE AND coalesce(wallet_type,'prepaid')='prepaid' FOR UPDATE;
  IF NOT FOUND OR w.balance IS NULL OR w.balance<0 THEN RAISE EXCEPTION 'POS_WALLET_INVALID'; END IF;
  UPDATE public.wallet_master SET balance=balance+f.amount,updated_at=now() WHERE id=w.id;
  INSERT INTO public.wallet_transactions(tenant_id,company_code,wallet_id,user_id,amount,type,reason,reference_id,
    reference_number,opening_balance,closing_balance,narration,status,entry_type,currency,reference_type)
    VALUES(p_tenant_id,p_company_code,w.id,bill.user_id,f.amount,'credit','pos_refund',f.id,
      'pos-refund:'||f.id,w.balance,w.balance+f.amount,'Touch Sale wallet refund','success','credit','INR','pos_refund')
    RETURNING id INTO tx;
  INSERT INTO nm_settlement.wallet_refund_links(refund_id,wallet_transaction_id,actor) VALUES(f.id,tx,a);
  UPDATE public.pos_refund_requests SET status='refunded',completed_at=clock_timestamp() WHERE id=f.id;
  UPDATE public.pos_returns SET refund_status='refunded' WHERE id=f.return_id AND refund_status='pending';
  IF NOT FOUND THEN RAISE EXCEPTION 'POS_REFUND_STATE_CHANGED'; END IF;
  RETURN jsonb_build_object('id',f.id::text,'status','refunded');
END $$;
REVOKE ALL ON FUNCTION public.pos_wallet_refund(bigint,text,bigint) FROM public,anon;
GRANT EXECUTE ON FUNCTION public.pos_wallet_refund(bigint,text,bigint) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;

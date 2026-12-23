-- Staged only; apply after partial-returns.sql. No payment API is called.
ALTER TABLE public.pos_refund_requests DROP CONSTRAINT pos_refund_requests_status_check,
  ADD CONSTRAINT pos_refund_requests_status_check CHECK (status IN ('pending','refunded','credited')),
  ADD COLUMN handled_by bigint REFERENCES public.admin_users(id),
  ADD COLUMN cash_shift_id bigint REFERENCES public.pos_cashier_shifts(id),
  ADD COLUMN completed_at timestamptz;
ALTER TABLE public.pos_returns DROP CONSTRAINT pos_returns_refund_status_check,
  ADD CONSTRAINT pos_returns_refund_status_check CHECK (refund_status IN ('pending','not_required','refunded','credited'));

CREATE TABLE nm_settlement.return_store_credits (
  code uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  refund_id bigint NOT NULL UNIQUE REFERENCES public.pos_refund_requests(id),
  tenant_id bigint NOT NULL, company_code text NOT NULL, customer_id bigint NOT NULL,
  value numeric(12,2) NOT NULL CHECK (value>0),
  balance numeric(12,2) NOT NULL CHECK (balance>=0 AND balance<=value)
);
ALTER TABLE nm_settlement.return_store_credits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON nm_settlement.return_store_credits FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.pos_refunds_list(p_tenant_id bigint,p_company_code text,p_before bigint DEFAULT NULL,
  p_status text DEFAULT 'pending')
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE actor bigint:=nm_settlement.counter_return_actor(p_tenant_id,p_company_code);
BEGIN
  IF p_status IS NULL OR p_status NOT IN ('pending','refunded','credited') THEN RAISE EXCEPTION 'POS_REFUND_INVALID'; END IF;
  RETURN (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.sort_id DESC),'[]') FROM (
    SELECT f.id sort_id,f.id::text id,r.id::text return_id,o.order_number bill_no,f.amount,f.payment_method method,
      f.status,f.requested_at,f.completed_at,f.provider_reference reference,
      f.handled_by IS NOT NULL claimed,coalesce(f.handled_by=actor,false) claimed_by_me,
      EXISTS (SELECT 1 FROM public.users cust WHERE cust.id=o.user_id AND cust.tenant_id=o.tenant_id
        AND cust.company_code=o.company_code AND cust.is_active IS TRUE) credit_eligible,cr.code::text credit_code,cr.balance credit_balance
    FROM public.pos_refund_requests f JOIN public.pos_returns r ON r.id=f.return_id
      JOIN public.orders o ON o.id=r.order_id LEFT JOIN nm_settlement.return_store_credits cr ON cr.refund_id=f.id
    WHERE o.tenant_id=p_tenant_id AND o.company_code=p_company_code AND o.order_type='pos_counter'
      AND o.cashier_admin_user_id IS NOT NULL AND (p_before IS NULL OR f.id<p_before) AND f.status=p_status
    ORDER BY f.id DESC LIMIT 51
  ) x);
END $$;

CREATE OR REPLACE FUNCTION public.pos_refund_resolve(p_tenant_id bigint,p_company_code text,p_refund_id bigint,
  p_action text,p_reference text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor bigint:=nm_settlement.counter_return_actor(p_tenant_id,p_company_code);
  f public.pos_refund_requests; bill public.orders; shift_id bigint; ref text:=nullif(btrim(p_reference),'');
  next_status text; credit uuid;
BEGIN
  IF p_action IS NULL OR p_action NOT IN ('claim','release','confirm','credit') THEN RAISE EXCEPTION 'POS_REFUND_INVALID'; END IF;
  SELECT q.* INTO f FROM public.pos_refund_requests q JOIN public.pos_returns r ON r.id=q.return_id
    JOIN public.orders o ON o.id=r.order_id
    WHERE q.id=p_refund_id AND o.tenant_id=p_tenant_id AND o.company_code=p_company_code
      AND o.order_type='pos_counter' AND o.cashier_admin_user_id IS NOT NULL FOR UPDATE OF q;
  IF NOT FOUND THEN RAISE EXCEPTION 'POS_REFUND_NOT_AVAILABLE'; END IF;
  IF f.payment_method NOT IN ('cash','upi','card') THEN RAISE EXCEPTION 'POS_REFUND_METHOD_UNSUPPORTED'; END IF;
  IF f.status<>'pending' THEN
    IF f.handled_by IS DISTINCT FROM actor OR NOT (
      (p_action='confirm' AND f.status='refunded' AND f.provider_reference IS NOT DISTINCT FROM ref)
      OR (p_action='credit' AND f.status='credited')
    ) THEN RAISE EXCEPTION 'POS_REFUND_ALREADY_RESOLVED'; END IF;
    SELECT code INTO credit FROM nm_settlement.return_store_credits WHERE refund_id=f.id;
    RETURN jsonb_build_object('id',f.id::text,'status',f.status,'credit_code',credit);
  END IF;
  IF f.handled_by IS NOT NULL AND f.handled_by<>actor THEN RAISE EXCEPTION 'POS_REFUND_CLAIMED'; END IF;
  IF p_action='claim' THEN
    IF f.handled_by=actor THEN RETURN jsonb_build_object('id',f.id::text,'status','claimed'); END IF;
    IF f.payment_method='cash' THEN
      SELECT s.id INTO shift_id FROM public.pos_cashier_shifts s WHERE s.tenant_id=p_tenant_id
        AND s.company_code=p_company_code AND s.admin_user_id=actor AND s.status='open';
      IF NOT FOUND THEN RAISE EXCEPTION 'POS_REFUND_OPEN_SHIFT_REQUIRED'; END IF;
    END IF;
    UPDATE public.pos_refund_requests SET handled_by=actor,cash_shift_id=shift_id WHERE id=f.id;
    RETURN jsonb_build_object('id',f.id::text,'status','claimed');
  ELSIF p_action='release' THEN
    UPDATE public.pos_refund_requests SET handled_by=NULL,cash_shift_id=NULL WHERE id=f.id;
    RETURN jsonb_build_object('id',f.id::text,'status','pending');
  ELSIF p_action='credit' THEN
    IF f.handled_by IS NOT NULL THEN RAISE EXCEPTION 'POS_REFUND_RELEASE_BEFORE_CREDIT'; END IF;
    SELECT o.* INTO STRICT bill FROM public.orders o JOIN public.pos_returns r ON r.order_id=o.id WHERE r.id=f.return_id;
    IF NOT EXISTS (SELECT 1 FROM public.users cust WHERE cust.id=bill.user_id AND cust.tenant_id=p_tenant_id
      AND cust.company_code=p_company_code AND cust.is_active IS TRUE)
    THEN RAISE EXCEPTION 'POS_REFUND_CREDIT_CUSTOMER_REQUIRED'; END IF;
    INSERT INTO nm_settlement.return_store_credits(refund_id,tenant_id,company_code,customer_id,value,balance)
      VALUES(f.id,p_tenant_id,p_company_code,bill.user_id,f.amount,f.amount) RETURNING code INTO credit;
    next_status:='credited';
  ELSE
    IF f.handled_by IS DISTINCT FROM actor THEN RAISE EXCEPTION 'POS_REFUND_CLAIM_REQUIRED'; END IF;
    IF f.payment_method='cash' THEN
      IF ref IS NOT NULL OR f.cash_shift_id IS NULL THEN RAISE EXCEPTION 'POS_REFUND_OPEN_SHIFT_REQUIRED'; END IF;
      PERFORM public.pos_cashier_shift_record_movement(f.cash_shift_id,'cash_out',f.amount,
        'Counter refund #'||f.id,f.idempotency_key,p_company_code,p_tenant_id);
    ELSIF ref IS NULL OR ref !~ '^[A-Za-z0-9][A-Za-z0-9._/-]{3,79}$' THEN
      RAISE EXCEPTION 'POS_REFUND_REFERENCE_REQUIRED';
    ELSE
      -- Count the same actual external payout only once inside this store.
      PERFORM pg_advisory_xact_lock(hashtextextended(p_tenant_id::text||':'||p_company_code||':'||lower(ref),0));
      IF EXISTS (SELECT 1 FROM public.pos_refund_requests q JOIN public.pos_returns r ON r.id=q.return_id
        JOIN public.orders o ON o.id=r.order_id WHERE o.tenant_id=p_tenant_id AND o.company_code=p_company_code
         AND q.id<>f.id AND q.status='refunded' AND lower(q.provider_reference)=lower(ref))
      THEN RAISE EXCEPTION 'POS_REFUND_REFERENCE_ALREADY_USED'; END IF;
    END IF;
    next_status:='refunded';
  END IF;
  UPDATE public.pos_refund_requests SET status=next_status,completed_at=clock_timestamp(),handled_by=actor,
    provider_reference=CASE WHEN next_status='refunded' AND f.payment_method<>'cash' THEN ref END WHERE id=f.id;
  UPDATE public.pos_returns SET refund_status=next_status WHERE id=f.return_id AND refund_status='pending';
  IF NOT FOUND THEN RAISE EXCEPTION 'POS_REFUND_STATE_CHANGED'; END IF;
  RETURN jsonb_build_object('id',f.id::text,'status',next_status,'credit_code',credit);
END $$;
REVOKE ALL ON FUNCTION public.pos_refunds_list(bigint,text,bigint,text),
  public.pos_refund_resolve(bigint,text,bigint,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pos_refunds_list(bigint,text,bigint,text),
  public.pos_refund_resolve(bigint,text,bigint,text,text) TO authenticated;

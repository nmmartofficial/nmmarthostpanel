-- Candidate only. Requires the original-bill return and refund/credit migrations.
-- Corrections preserve the original invoice. GST credit-note issuance is separate.
BEGIN;
SET LOCAL lock_timeout='3s';
CREATE TABLE nm_settlement.pos_return_intents (
  return_id bigint PRIMARY KEY REFERENCES public.pos_returns(id),
  tenant_id bigint NOT NULL, company_code text NOT NULL, order_id bigint NOT NULL REFERENCES public.orders(id),
  request_id uuid NOT NULL, actor bigint NOT NULL, purpose text NOT NULL CHECK(purpose IN ('correction','exchange')),
  explanation text NOT NULL CHECK(length(explanation) BETWEEN 4 AND 500),
  lines jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(tenant_id,company_code,request_id)
);
ALTER TABLE nm_settlement.pos_return_intents ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON nm_settlement.pos_return_intents FROM PUBLIC,anon,authenticated;
CREATE FUNCTION public.pos_counter_adjustment_save(p_tenant_id bigint,p_company_code text,p_order_id bigint,
  p_lines jsonb,p_purpose text,p_explanation text,p_request uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor bigint:=nm_settlement.counter_return_actor(p_tenant_id,p_company_code);
  bill public.orders; prior nm_settlement.pos_return_intents; result jsonb; explanation text:=btrim(p_explanation);
BEGIN
  IF p_request IS NULL OR p_purpose NOT IN ('correction','exchange') OR p_purpose IS NULL
    OR explanation IS NULL OR length(explanation) NOT BETWEEN 4 AND 500
    OR jsonb_typeof(p_lines) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'POS_ADJUSTMENT_INVALID'; END IF;
  PERFORM 1 FROM public.orders WHERE id=p_order_id AND tenant_id=p_tenant_id
    AND company_code=p_company_code FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'POS_RETURN_BILL_UNAVAILABLE'; END IF;
  SELECT * INTO prior FROM nm_settlement.pos_return_intents WHERE tenant_id=p_tenant_id
    AND company_code=p_company_code AND request_id=p_request;
  IF FOUND THEN
    IF prior.order_id<>p_order_id OR prior.actor<>actor OR prior.purpose<>p_purpose
      OR prior.explanation<>explanation OR prior.lines<>p_lines THEN RAISE EXCEPTION 'POS_ADJUSTMENT_CONFLICT'; END IF;
    RETURN public.pos_counter_return_save(p_tenant_id,p_company_code,p_order_id,p_lines,
      CASE WHEN p_purpose='exchange' THEN 'Wrong item' ELSE 'Other' END,p_request);
  END IF;
  IF EXISTS(SELECT 1 FROM public.pos_returns WHERE idempotency_key=p_request)
    THEN RAISE EXCEPTION 'POS_ADJUSTMENT_CONFLICT'; END IF;
  bill:=nm_settlement.counter_return_bill(p_tenant_id,p_company_code,p_order_id);
  IF p_purpose='exchange' AND NOT EXISTS(SELECT 1 FROM public.users u WHERE u.id=bill.user_id
    AND u.tenant_id=p_tenant_id AND u.company_code=p_company_code AND u.is_active IS TRUE)
    THEN RAISE EXCEPTION 'POS_EXCHANGE_CUSTOMER_REQUIRED'; END IF;
  IF p_purpose='correction' THEN
    IF EXISTS(SELECT 1 FROM public.pos_returns WHERE order_id=bill.id AND status='accepted')
      OR EXISTS(SELECT 1 FROM public.order_items i WHERE i.order_id=bill.id AND
        (coalesce(i.is_returned,false) OR NOT EXISTS (
          SELECT 1 FROM jsonb_array_elements(p_lines) j WHERE j->>'id'=i.id::text
          AND CASE WHEN coalesce(j->>'qty','') ~ '^[0-9]{1,9}([.][0-9]{1,3})?$'
            THEN (j->>'qty')::numeric=coalesce(i.quantity,i.qty) ELSE false END)))
      THEN RAISE EXCEPTION 'POS_CORRECTION_REQUIRES_FULL_BILL'; END IF;
  END IF;
  result:=public.pos_counter_return_save(p_tenant_id,p_company_code,p_order_id,p_lines,
    CASE WHEN p_purpose='exchange' THEN 'Wrong item' ELSE 'Other' END,p_request);
  INSERT INTO nm_settlement.pos_return_intents(return_id,tenant_id,company_code,order_id,request_id,actor,purpose,explanation,lines)
    VALUES((result->>'id')::bigint,p_tenant_id,p_company_code,p_order_id,p_request,actor,p_purpose,explanation,p_lines);
  RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.pos_counter_adjustment_save(bigint,text,bigint,jsonb,text,text,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.pos_counter_adjustment_save(bigint,text,bigint,jsonb,text,text,uuid) TO authenticated;
CREATE FUNCTION public.pos_counter_adjustment_history(p_tenant_id bigint,p_company_code text,p_order_id bigint)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM nm_settlement.counter_return_actor(p_tenant_id,p_company_code);
  RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('return_id',i.return_id::text,'purpose',i.purpose,
    'explanation',i.explanation,'created_at',i.created_at,'refund_status',r.refund_status,
    'replacement_bills',coalesce((SELECT jsonb_agg(jsonb_build_object('id',o.id::text,
      'number',o.order_number,'amount',d.amount) ORDER BY o.id)
      FROM nm_settlement.return_store_credits cr JOIN nm_settlement.return_credit_redemptions d ON d.credit_code=cr.code
      JOIN public.orders o ON o.id=d.order_id AND o.tenant_id=p_tenant_id AND o.company_code=p_company_code
      WHERE cr.refund_id=f.id AND cr.tenant_id=p_tenant_id AND cr.company_code=p_company_code),'[]'::jsonb)
    ) ORDER BY i.created_at DESC)
    FROM nm_settlement.pos_return_intents i JOIN public.pos_returns r ON r.id=i.return_id
      LEFT JOIN public.pos_refund_requests f ON f.return_id=r.id
    WHERE i.tenant_id=p_tenant_id AND i.company_code=p_company_code AND i.order_id=p_order_id),'[]'::jsonb);
END $$;
REVOKE ALL ON FUNCTION public.pos_counter_adjustment_history(bigint,text,bigint) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.pos_counter_adjustment_history(bigint,text,bigint) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;

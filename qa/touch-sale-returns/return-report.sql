-- Report accepted counter returns by the date the return occurred, not the sale date.
CREATE OR REPLACE FUNCTION public.pos_counter_return_totals(
  p_tenant_id bigint,p_company_code text,p_from date,p_to date
) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE actor bigint:=nm_settlement.counter_return_actor(p_tenant_id,p_company_code);
  totals jsonb;
BEGIN
  IF p_from IS NULL OR p_to IS NULL OR NOT isfinite(p_from) OR NOT isfinite(p_to)
     OR p_to-p_from NOT BETWEEN 1 AND 31 THEN RAISE EXCEPTION 'POS_RETURN_REPORT_DATES'; END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object('day',x.return_day,'count',x.n,'amount',x.amount,
    'pending',x.pending) ORDER BY x.return_day),'[]') INTO totals
  FROM (
    SELECT (r.created_at AT TIME ZONE 'Asia/Kolkata')::date AS return_day,count(*) n,
      sum(r.return_amount) amount,coalesce(sum(r.return_amount) FILTER (WHERE r.refund_status='pending'),0) pending
    FROM public.pos_returns r JOIN public.orders o ON o.id=r.order_id
    WHERE o.tenant_id=p_tenant_id AND o.company_code=p_company_code
      AND o.order_type='pos_counter' AND o.cashier_admin_user_id IS NOT NULL
      AND r.status='accepted'
      AND r.created_at >= (p_from::timestamp AT TIME ZONE 'Asia/Kolkata')
      AND r.created_at < (p_to::timestamp AT TIME ZONE 'Asia/Kolkata')
    GROUP BY 1
  ) x;
  RETURN totals;
END $$;
REVOKE ALL ON FUNCTION public.pos_counter_return_totals(bigint,text,date,date) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pos_counter_return_totals(bigint,text,date,date) TO authenticated;

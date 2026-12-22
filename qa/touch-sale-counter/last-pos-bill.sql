-- Read-only register ticker. The receipt ledger is not exposed to clients.
CREATE OR REPLACE FUNCTION public.pos_last_counter_bill(p_tenant_id bigint,p_company_code text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $ticker$
DECLARE result jsonb;
BEGIN
  PERFORM nm_settlement.cashier(p_tenant_id,p_company_code);
  SELECT jsonb_build_object(
    'order_number',o.order_number,'created_at',o.created_at,'amount',o.total_amount,
    'cash',CASE WHEN r.order_id IS NOT NULL THEN r.cash
      WHEN lower(o.payment_method)='cash' THEN o.total_amount
      WHEN lower(o.payment_method) IN ('upi','card') THEN 0 ELSE NULL END,
    'upi',CASE WHEN r.order_id IS NOT NULL THEN r.upi
      WHEN lower(o.payment_method)='upi' THEN o.total_amount
      WHEN lower(o.payment_method) IN ('cash','card') THEN 0 ELSE NULL END
  ) INTO result
  FROM public.orders o
  LEFT JOIN nm_settlement.receipts r ON r.order_id=o.id AND r.tenant=p_tenant_id::text AND r.company=p_company_code
  WHERE o.tenant_id=p_tenant_id AND o.company_code=p_company_code
    AND o.order_type='pos_counter' AND lower(o.payment_status)='paid'
    AND o.order_number IS NOT NULL AND NOT coalesce(o.is_deleted,false)
  ORDER BY o.id DESC LIMIT 1;
  RETURN result;
END
$ticker$;
REVOKE ALL ON FUNCTION public.pos_last_counter_bill(bigint,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pos_last_counter_bill(bigint,text) TO authenticated;

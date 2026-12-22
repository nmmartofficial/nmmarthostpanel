-- Targeted AppHost migration. Keep the legacy Orders RPCs and online checkout unchanged.
CREATE OR REPLACE FUNCTION nm_settlement.counter_return_actor(t bigint,c text)
RETURNS bigint LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE actor bigint:=nm_settlement.cashier(t,c);
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.admin_users WHERE id=actor AND lower(role) IN ('admin','super_admin','manager')) THEN
    RAISE EXCEPTION 'POS_RETURN_NOT_AUTHORIZED' USING ERRCODE='42501';
  END IF;
  RETURN actor;
END $$;

CREATE OR REPLACE FUNCTION nm_settlement.counter_return_bill(t bigint,c text,b bigint)
RETURNS public.orders LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE bill public.orders;
BEGIN
  SELECT * INTO bill FROM public.orders o
  WHERE o.id=b AND o.tenant_id=t AND o.company_code=c AND o.order_type='pos_counter'
    AND o.cashier_admin_user_id IS NOT NULL AND o.payment_status='paid' AND NOT coalesce(o.is_deleted,false)
    AND lower(coalesce(o.order_status,o.status,'')) NOT IN ('cancelled','canceled','void','voided','returned');
  IF NOT FOUND THEN RAISE EXCEPTION 'POS_RETURN_BILL_UNAVAILABLE'; END IF;
  RETURN bill;
END $$;

CREATE OR REPLACE FUNCTION nm_settlement.counter_return_method(b public.orders)
RETURNS text LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT CASE
  WHEN b.total_amount>0 AND r.cash=b.total_amount AND r.upi=0 AND r.card=0 THEN 'cash'
  WHEN b.total_amount>0 AND r.upi=b.total_amount AND r.cash=0 AND r.card=0 THEN 'upi'
  WHEN b.total_amount>0 AND r.card=b.total_amount AND r.cash=0 AND r.upi=0 THEN 'card'
 END FROM nm_settlement.receipts r
 WHERE r.order_id=b.id AND r.tenant=b.tenant_id::text AND r.company=b.company_code
$$;

CREATE OR REPLACE FUNCTION public.pos_counter_return_details(p_tenant_id bigint,p_company_code text,p_order_id bigint)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE actor bigint:=nm_settlement.counter_return_actor(p_tenant_id,p_company_code);
  bill public.orders:=nm_settlement.counter_return_bill(p_tenant_id,p_company_code,p_order_id);
  lines jsonb; history jsonb;
BEGIN
  SELECT coalesce(jsonb_agg(jsonb_build_object('id',i.id::text,'name',i.product_name,
    'sold',coalesce(i.quantity,i.qty),'returned',coalesce(x.qty,0),
    'remaining',CASE WHEN coalesce(i.is_returned,false) THEN 0 ELSE greatest(0,coalesce(i.quantity,i.qty)-coalesce(x.qty,0)) END
    ) ORDER BY i.id),'[]') INTO lines
  FROM public.order_items i LEFT JOIN LATERAL (
    SELECT sum(ri.quantity) qty FROM public.pos_return_items ri JOIN public.pos_returns ret ON ret.id=ri.return_id
    WHERE ret.order_id=bill.id AND ret.status='accepted' AND ri.order_item_id=i.id
  ) x ON true WHERE i.order_id=bill.id AND i.tenant_id=p_tenant_id AND i.company_code=p_company_code;
  SELECT coalesce(jsonb_agg(jsonb_build_object('id',r.id::text,'created_at',r.created_at,'amount',r.return_amount,
    'refund_status',r.refund_status,'method',r.refund_method) ORDER BY r.id DESC),'[]') INTO history
  FROM public.pos_returns r WHERE r.order_id=bill.id AND r.status='accepted';
  RETURN jsonb_build_object('method',nm_settlement.counter_return_method(bill),'lines',lines,'history',history);
END $$;

CREATE OR REPLACE FUNCTION public.pos_counter_return_save(
 p_tenant_id bigint,p_company_code text,p_order_id bigint,p_lines jsonb,p_reason text,p_request uuid
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor bigint:=nm_settlement.counter_return_actor(p_tenant_id,p_company_code);
  bill public.orders; it public.order_items; prior public.pos_returns; req record;
  tender text; basket numeric; previous numeric; sold numeric; before_line numeric; value_line numeric;
  amount numeric:=0; already numeric; line_refund numeric; restored numeric; rid bigint; line_count integer;
BEGIN
  IF p_request IS NULL OR p_reason IS NULL OR p_reason NOT IN ('Customer return','Damaged item','Wrong item','Other')
     OR jsonb_typeof(p_lines) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'POS_RETURN_INVALID'; END IF;
  IF jsonb_array_length(p_lines) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'POS_RETURN_INVALID'; END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_lines) j WHERE
      coalesce(j->>'id','') !~ '^[1-9][0-9]{0,17}$' OR
      coalesce(j->>'qty','') !~ '^[0-9]{1,9}([.][0-9]{1,3})?$' OR
      jsonb_typeof(j->'restock') IS DISTINCT FROM 'boolean')
  THEN RAISE EXCEPTION 'POS_RETURN_INVALID'; END IF;
  IF (SELECT count(DISTINCT j->>'id') FROM jsonb_array_elements(p_lines) j) <> jsonb_array_length(p_lines)
  THEN RAISE EXCEPTION 'POS_RETURN_INVALID'; END IF;

  -- A lock on the sold bill serializes concurrent returns across counters.
  PERFORM 1 FROM public.orders WHERE id=p_order_id AND tenant_id=p_tenant_id AND company_code=p_company_code FOR UPDATE;
  bill:=nm_settlement.counter_return_bill(p_tenant_id,p_company_code,p_order_id);
  SELECT * INTO prior FROM public.pos_returns WHERE idempotency_key=p_request;
  IF FOUND THEN
    IF prior.order_id<>bill.id OR prior.processed_by_admin_user_id<>actor OR prior.auth_user_id<>auth.uid()
      OR prior.reason<>p_reason OR
      (SELECT count(*) FROM public.pos_return_items WHERE return_id=prior.id)<>jsonb_array_length(p_lines)
      OR EXISTS (SELECT 1 FROM jsonb_array_elements(p_lines) j WHERE NOT EXISTS (
        SELECT 1 FROM public.pos_return_items ri WHERE ri.return_id=prior.id AND ri.order_item_id=(j->>'id')::bigint
        AND ri.quantity=(j->>'qty')::numeric AND ri.restockable=(j->>'restock')::boolean))
    THEN RAISE EXCEPTION 'POS_RETURN_REQUEST_CONFLICT'; END IF;
    RETURN jsonb_build_object('id',prior.id::text,'amount',prior.return_amount,'refund_status',prior.refund_status,'method',prior.refund_method);
  END IF;

  tender:=nm_settlement.counter_return_method(bill);
  IF tender IS NULL THEN RAISE EXCEPTION 'POS_RETURN_TENDER_UNSUPPORTED'; END IF;
  SELECT sum(i.total),count(*) FILTER (WHERE i.total IS NULL OR i.total<0)
    INTO basket,line_count FROM public.order_items i
    WHERE i.order_id=bill.id AND i.tenant_id=p_tenant_id AND i.company_code=p_company_code;
  -- Only use reconciled as-sold values; do not infer tax or refunds for legacy/adjusted totals.
  IF basket IS NULL OR basket<=0 OR line_count>0 OR coalesce(bill.delivery_charge,0)<>0 OR
     coalesce(bill.cess_amount,0)<>0 OR basket<>bill.total_amount
  THEN RAISE EXCEPTION 'POS_RETURN_TOTAL_REVIEW'; END IF;

  INSERT INTO public.pos_returns(order_id,processed_by_admin_user_id,auth_user_id,idempotency_key,reason,
    return_amount,refund_status,refund_method)
    VALUES(bill.id,actor,auth.uid(),p_request,p_reason,0,'not_required',tender) RETURNING id INTO rid;
  -- Consistent product-lock order across different bills; within a bill all returns share its row lock.
  FOR req IN SELECT (j->>'id')::bigint id,(j->>'qty')::numeric qty,(j->>'restock')::boolean restock
    FROM jsonb_array_elements(p_lines) j
    LEFT JOIN public.order_items i ON i.id=(j->>'id')::bigint AND i.order_id=bill.id
    ORDER BY i.product_id NULLS LAST,i.id
  LOOP
    IF req.qty<=0 OR (p_reason='Damaged item' AND req.restock) THEN RAISE EXCEPTION 'POS_RETURN_INVALID'; END IF;
    SELECT * INTO it FROM public.order_items i WHERE i.id=req.id AND i.order_id=bill.id
      AND i.tenant_id=p_tenant_id AND i.company_code=p_company_code FOR UPDATE;
    IF NOT FOUND OR coalesce(it.is_returned,false) THEN RAISE EXCEPTION 'POS_RETURN_LINE_UNAVAILABLE'; END IF;
    sold:=coalesce(it.quantity,it.qty);
    SELECT coalesce(sum(ri.quantity),0) INTO previous
      FROM public.pos_return_items ri JOIN public.pos_returns rr ON rr.id=ri.return_id
      WHERE rr.order_id=bill.id AND rr.status='accepted' AND ri.order_item_id=it.id;
    IF sold IS NULL OR sold<=0 OR previous+req.qty>sold THEN RAISE EXCEPTION 'POS_RETURN_TOO_MANY'; END IF;
    before_line:=previous/sold;
    value_line:=(previous+req.qty)/sold;
    line_refund:=round(it.total*value_line,2)-round(it.total*before_line,2);
    amount:=amount+line_refund;
    INSERT INTO public.pos_return_items(return_id,order_item_id,product_id,product_name,quantity,unit_rate,
      discount_amount,gst_percent,gst_amount,total_amount,restockable)
    VALUES(rid,it.id,it.product_id,coalesce(it.product_name,'Item'),req.qty,coalesce(it.rate,it.price,0),
      round(coalesce(it.discount_amount,0)*value_line,2)-round(coalesce(it.discount_amount,0)*before_line,2),
      coalesce(it.gst_percent,0),round(coalesce(it.gst_amount,0)*value_line,2)-round(coalesce(it.gst_amount,0)*before_line,2),
      line_refund,req.restock);
    IF req.restock THEN
      UPDATE public.products SET stock=coalesce(stock,0)+req.qty,updated_at=now()
        WHERE id=it.product_id AND tenant_id=p_tenant_id AND company_code=p_company_code AND NOT coalesce(is_deleted,false)
        RETURNING stock INTO restored;
      IF NOT FOUND THEN RAISE EXCEPTION 'POS_RETURN_STOCK_UNAVAILABLE'; END IF;
      INSERT INTO public.inventory_logs(tenant_id,company_code,product_id,old_stock,new_stock,
        change_qty,change_type,reference_id,admin_user_id,narration)
      VALUES(p_tenant_id,p_company_code,it.product_id,restored-req.qty,restored,req.qty,'pos_return',rid,actor,'Original POS bill '||bill.order_number);
    END IF;
  END LOOP;
  SELECT coalesce(sum(r.return_amount),0) INTO already FROM public.pos_returns r
    WHERE r.order_id=bill.id AND r.status='accepted' AND r.id<>rid;
  IF already+amount>bill.total_amount THEN RAISE EXCEPTION 'POS_RETURN_TOTAL_REVIEW'; END IF;
  UPDATE public.pos_returns SET return_amount=amount,
    refund_status=CASE WHEN amount>0 THEN 'pending' ELSE 'not_required' END WHERE id=rid;
  IF amount>0 THEN
    INSERT INTO public.pos_refund_requests(return_id,idempotency_key,payment_method,amount)
    VALUES(rid,p_request,tender,amount);
  END IF;
  RETURN jsonb_build_object('id',rid::text,'amount',amount,
    'refund_status',CASE WHEN amount>0 THEN 'pending' ELSE 'not_required' END,'method',tender);
END $$;

REVOKE ALL ON FUNCTION nm_settlement.counter_return_actor(bigint,text),
 nm_settlement.counter_return_bill(bigint,text,bigint), nm_settlement.counter_return_method(public.orders)
 FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.pos_counter_return_details(bigint,text,bigint),
 public.pos_counter_return_save(bigint,text,bigint,jsonb,text,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pos_counter_return_details(bigint,text,bigint),
 public.pos_counter_return_save(bigint,text,bigint,jsonb,text,uuid) TO authenticated;

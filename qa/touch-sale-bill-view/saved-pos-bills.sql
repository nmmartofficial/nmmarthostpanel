-- New lines retain their as-sold barcode/MRP. Older bills are not backfilled.
SET LOCAL lock_timeout='3s';
ALTER TABLE public.order_items ADD COLUMN IF NOT EXISTS pos_mrp numeric,
  ADD COLUMN IF NOT EXISTS pos_barcode text;
ALTER TABLE nm_settlement.receipts ADD COLUMN IF NOT EXISTS cash_tendered numeric(16,2),
  ADD COLUMN IF NOT EXISTS cash_change numeric(16,2);

DO $migration$
DECLARE
  d text := pg_get_functiondef('nm_settlement.place_pos_order_v2(jsonb)'::regprocedure);
  w text := pg_get_functiondef('public.pos_checkout_once(jsonb)'::regprocedure);
  a constant text := $a$    hsn_code_snapshot,
    total
  )
  SELECT$a$;
  b constant text := $b$    line->>'hsn_code',
    (line->>'total')::NUMERIC
  FROM jsonb_array_elements(v_prepared_lines) AS lines(line);$b$;
  c constant text := 'UPDATE nm_settlement.receipts SET order_id=saved WHERE tenant=t::text AND company=c AND request_id=k;';
BEGIN
  IF md5(d)<>'f04623b86b4c634624866f00e174b9a5' OR md5(w)<>'5cc9fb695d3db4cb3dc6abdd80c169a2'
     OR strpos(d,a)=0 OR strpos(d,b)=0 OR strpos(w,c)=0
  THEN RAISE EXCEPTION 'Unexpected POS checkout baseline; bill snapshot migration refused'; END IF;
  EXECUTE replace(replace(d,a,$a$    hsn_code_snapshot,
    total,
    pos_mrp,
    pos_barcode
  )
  SELECT$a$),b,$b$    line->>'hsn_code',
    (line->>'total')::NUMERIC,
    product.mrp,
    product.barcode
  FROM jsonb_array_elements(v_prepared_lines) AS lines(line)
  JOIN public.products product ON product.id=(line->>'product_id')::bigint
    AND product.tenant_id=v_tenant_id AND product.company_code=v_company_code;$b$);
  EXECUTE replace(w,c,'UPDATE nm_settlement.receipts SET order_id=saved,cash_tendered=x+change_due,cash_change=change_due WHERE tenant=t::text AND company=c AND request_id=k;');
END
$migration$;

-- Existing role/tenant authority. Cashiers can only see their own paid bills;
-- managers and administrators can search across their store.
CREATE OR REPLACE FUNCTION nm_settlement.pos_bill_reader(p_tenant bigint,p_company text)
RETURNS bigint LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $reader$
DECLARE actor bigint:=nm_settlement.cashier(p_tenant,p_company); staff_role text;
BEGIN
  SELECT lower(role) INTO STRICT staff_role FROM public.admin_users
    WHERE id=actor AND tenant_id=p_tenant AND company_code=p_company;
  RETURN CASE WHEN staff_role IN ('admin','super_admin','manager') THEN NULL ELSE actor END;
END
$reader$;

CREATE OR REPLACE FUNCTION nm_settlement.saved_bill_tenders(r nm_settlement.receipts)
RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $tenders$
  SELECT CASE WHEN r.order_id IS NOT NULL THEN jsonb_build_object('cash',r.cash,'upi',r.upi,'card',r.card,
    'cash_tendered',r.cash_tendered,'cash_change',r.cash_change) ELSE null END
$tenders$;
REVOKE ALL ON FUNCTION nm_settlement.pos_bill_reader(bigint,text),nm_settlement.saved_bill_tenders(nm_settlement.receipts) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.pos_saved_bills(
  p_tenant_id bigint,p_company_code text,p_from date,p_to date,p_search text DEFAULT '',p_before bigint DEFAULT NULL
)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $list$
DECLARE own_only bigint:=nm_settlement.pos_bill_reader(p_tenant_id,p_company_code);
  term text:=lower(btrim(coalesce(p_search,'')));
  payload jsonb;
BEGIN
  IF p_from IS NULL OR p_to IS NULL OR NOT isfinite(p_from) OR NOT isfinite(p_to)
      OR p_from>p_to OR p_to-p_from>366 OR length(term)>80
  THEN RAISE EXCEPTION 'POS_BILL_FILTER_INVALID'; END IF;
  SELECT coalesce(jsonb_agg(
    jsonb_build_object('id',x.id::text,'order_number',x.order_number,'created_at',x.created_at,'customer_name',x.customer_name,
      'customer_mobile',x.user_mobile,'payment_method',x.payment_method,'payment_status',x.payment_status,
      'order_status',x.order_status,'total_amount',x.total_amount,'tenders',x.tenders)
    ORDER BY x.id DESC),'[]'::jsonb) INTO payload
  FROM (
    SELECT o.id,o.order_number,o.created_at,o.customer_name,o.user_mobile,o.payment_method,o.payment_status,o.order_status,o.total_amount,
      nm_settlement.saved_bill_tenders(r) tenders
    FROM public.orders o
    LEFT JOIN nm_settlement.receipts r ON r.order_id=o.id AND r.tenant=p_tenant_id::text AND r.company=p_company_code
    WHERE o.tenant_id=p_tenant_id AND o.company_code=p_company_code
      AND o.order_type='pos_counter' AND o.cashier_admin_user_id IS NOT NULL
      AND (own_only IS NULL OR o.cashier_admin_user_id=own_only)
      AND o.payment_status='paid' AND NOT coalesce(o.is_deleted,false)
      AND o.created_at >= (p_from::timestamp AT TIME ZONE 'Asia/Kolkata')
      AND o.created_at < ((p_to+1)::timestamp AT TIME ZONE 'Asia/Kolkata')
      AND (p_before IS NULL OR o.id<p_before)
      AND (term='' OR strpos(lower(coalesce(o.order_number,'')),term)>0
        OR strpos(lower(coalesce(o.customer_name,'')),term)>0 OR strpos(coalesce(o.user_mobile,''),term)>0)
    ORDER BY o.id DESC LIMIT 51
  ) x;
  RETURN payload;
END
$list$;

CREATE OR REPLACE FUNCTION public.pos_saved_bill_invoice(p_tenant_id bigint,p_company_code text,p_order_id bigint)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $details$
DECLARE own_only bigint:=nm_settlement.pos_bill_reader(p_tenant_id,p_company_code);
  hdr public.orders%ROWTYPE; items jsonb; tenders jsonb;
BEGIN
  SELECT o.* INTO hdr FROM public.orders o
   WHERE o.id=p_order_id AND o.tenant_id=p_tenant_id AND o.company_code=p_company_code
     AND o.order_type='pos_counter' AND o.cashier_admin_user_id IS NOT NULL
     AND (own_only IS NULL OR o.cashier_admin_user_id=own_only)
     AND o.payment_status='paid' AND NOT coalesce(o.is_deleted,false);
  IF NOT FOUND THEN RAISE EXCEPTION 'POS_BILL_NOT_AVAILABLE'; END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id',i.id,'product_name',i.product_name,'product_id',i.product_id,'quantity',coalesce(i.quantity,i.qty),
    'rate',coalesce(i.rate,i.price),'total',i.total,'gst_percent',i.gst_percent,'gst_amount',i.gst_amount,
    'discount_amount',i.discount_amount,'hsn_code_snapshot',i.hsn_code_snapshot,'pos_mrp',i.pos_mrp,'pos_barcode',i.pos_barcode
  ) ORDER BY i.id),'[]'::jsonb) INTO items
    FROM public.order_items i WHERE i.order_id=hdr.id AND i.tenant_id=p_tenant_id AND i.company_code=p_company_code;
  SELECT nm_settlement.saved_bill_tenders(r) INTO tenders
    FROM nm_settlement.receipts r WHERE r.order_id=hdr.id AND r.tenant=p_tenant_id::text AND r.company=p_company_code;
  RETURN jsonb_build_object('id',hdr.id::text,'order_number',hdr.order_number,'created_at',hdr.created_at,
    'customer_name',hdr.customer_name,'user_mobile',hdr.user_mobile,'total_amount',hdr.total_amount,
    'payment_method',hdr.payment_method,'payment_status',hdr.payment_status,'order_status',hdr.order_status,
    'subtotal',hdr.subtotal,'discount',hdr.discount,'delivery_charge',hdr.delivery_charge,'round_off',hdr.round_off,
    'cgst_amount',hdr.cgst_amount,'sgst_amount',hdr.sgst_amount,'igst_amount',hdr.igst_amount,'cess_amount',hdr.cess_amount,
    'pos_seller_gstin',hdr.pos_seller_gstin,'pos_supply_state',hdr.pos_supply_state,
    'total_gst',hdr.total_gst,'tenders',tenders,'items',items);
END
$details$;

REVOKE ALL ON FUNCTION public.pos_saved_bills(bigint,text,date,date,text,bigint),public.pos_saved_bill_invoice(bigint,text,bigint) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.pos_saved_bills(bigint,text,date,date,text,bigint),public.pos_saved_bill_invoice(bigint,text,bigint) TO authenticated;

-- Additive AppHost migration. Do not rewrite historic receipts or product master costs.
SET LOCAL lock_timeout='4s';

ALTER TABLE public.purchase_items
  ADD COLUMN IF NOT EXISTS barcode_snapshot varchar(50),
  ADD COLUMN IF NOT EXISTS batch_number varchar(60),
  ADD COLUMN IF NOT EXISTS expiry_date date;

-- A supplier can restart invoice numbers in a new financial year.
-- If imported historical duplicates are present, fail deployment rather than removing any.
CREATE UNIQUE INDEX IF NOT EXISTS purchases_supplier_fy_invoice_once
ON public.purchases (tenant_id,company_code,supplier_id,
  (extract(year from invoice_date)::integer - (extract(month from invoice_date)<4)::integer),
  (lower(btrim(invoice_number))))
WHERE NOT coalesce(is_deleted,false) AND invoice_date IS NOT NULL AND length(btrim(invoice_number))>0;

CREATE OR REPLACE FUNCTION public.create_purchase_entry_v2(p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $purchase$
DECLARE
  h jsonb:=p_payload->'purchase_header'; rows_json jsonb:=p_payload->'items'; line jsonb;
  sid bigint; tenant bigint; company text; actor bigint; invoice text; invoice_day date;
  pid bigint; purchase_id bigint; q numeric; r numeric; gst numeric; amount numeric;
  paid numeric; base numeric; tax numeric; net numeric; subtotal numeric:=0; taxes numeric:=0;
  batch text; expiry date; duplicate_key text; seen text[]:=ARRAY[]::text[];
  p public.products%ROWTYPE; before_stock numeric; after_stock numeric;
  staged jsonb:='[]'::jsonb; conflict_constraint text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'PURCHASE_NOT_AUTHORIZED' USING ERRCODE='42501'; END IF;
  IF jsonb_typeof(h) IS DISTINCT FROM 'object' OR jsonb_typeof(rows_json) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'INVALID_PURCHASE_PAYLOAD';
  END IF;
  IF jsonb_array_length(rows_json) NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION 'INVALID_PURCHASE_LINES'; END IF;
  sid:=(h->>'supplier_id')::bigint;
  -- Supplier ID also gives safe scope to a cached older admin frontend.
  SELECT a.tenant_id,a.company_code INTO tenant,company
  FROM public.account_master a WHERE a.id=sid AND lower(a.account_type)='supplier'
    AND coalesce(a.is_active,true) AND NOT coalesce(a.is_deleted,false);
  IF NOT FOUND OR (h ? 'tenant_id' AND h->>'tenant_id' IS DISTINCT FROM tenant::text)
     OR (h ? 'company_code' AND h->>'company_code' IS DISTINCT FROM company) THEN
    RAISE EXCEPTION 'INVALID_PURCHASE_SUPPLIER';
  END IF;
  actor:=nm_settlement.cashier(tenant,company);
  IF NOT EXISTS (SELECT 1 FROM public.admin_users a WHERE a.id=actor AND a.tenant_id=tenant AND a.company_code=company
    AND lower(a.role) IN ('admin','super_admin','manager')) THEN
    RAISE EXCEPTION 'PURCHASE_NOT_AUTHORIZED' USING ERRCODE='42501';
  END IF;
  invoice:=btrim(h->>'invoice_number');
  IF invoice IS NULL OR length(invoice) NOT BETWEEN 1 AND 50
     OR coalesce(h->>'invoice_date','') !~ '^\d{4}-\d{2}-\d{2}$' THEN RAISE EXCEPTION 'INVALID_PURCHASE_INVOICE'; END IF;
  invoice_day:=(h->>'invoice_date')::date;
  IF h->>'tax_type' IS DISTINCT FROM 'Exclude' OR coalesce((h->>'discount_amount')::numeric,0)<>0
      OR coalesce((h->>'round_off')::numeric,0)<>0 THEN
    RAISE EXCEPTION 'PURCHASE_TERMS_UNSUPPORTED';
  END IF;
  paid:=(h->>'paid_amount')::numeric;
  IF NOT coalesce(paid>=0 AND paid<1e12 AND paid=round(paid,2),false) THEN RAISE EXCEPTION 'INVALID_PURCHASE_PAYMENT'; END IF;

  -- Lock catalogue rows in product ID order across concurrent receipts.
  FOR line IN SELECT value FROM jsonb_array_elements(rows_json) ORDER BY (value->>'product_id')::bigint LOOP
    pid:=(line->>'product_id')::bigint; q:=(line->>'quantity')::numeric;
    r:=(line->>'rate')::numeric; gst:=(line->>'gst_percent')::numeric;
    IF NOT coalesce(q>0 AND q<1e9 AND q=round(q,3) AND r>=0 AND r<1e10 AND r=round(r,2)
      AND gst BETWEEN 0 AND 100 AND gst=round(gst,2),false) THEN RAISE EXCEPTION 'INVALID_PURCHASE_LINE_VALUES'; END IF;
    IF coalesce((line->>'discount_percent')::numeric,0)<>0 OR coalesce((line->>'discount_amount')::numeric,0)<>0 THEN
      RAISE EXCEPTION 'PURCHASE_TERMS_UNSUPPORTED';
    END IF;
    batch:=nullif(btrim(line->>'batch_number'),'');
    IF length(batch)>60 THEN RAISE EXCEPTION 'INVALID_PURCHASE_BATCH'; END IF;
    expiry:=NULL;
    IF nullif(line->>'expiry_date','') IS NOT NULL THEN
      IF (line->>'expiry_date') !~ '^\d{4}-\d{2}-\d{2}$' THEN RAISE EXCEPTION 'INVALID_PURCHASE_EXPIRY'; END IF;
      expiry:=(line->>'expiry_date')::date;
      IF expiry<invoice_day OR expiry<=(now() AT TIME ZONE 'Asia/Kolkata')::date THEN RAISE EXCEPTION 'INVALID_PURCHASE_EXPIRY'; END IF;
    END IF;
    duplicate_key:=pid::text||':'||lower(coalesce(batch,''));
    IF duplicate_key=ANY(seen) THEN RAISE EXCEPTION 'DUPLICATE_PURCHASE_BATCH'; END IF;
    seen:=array_append(seen,duplicate_key);

    SELECT * INTO p FROM public.products WHERE id=pid AND tenant_id=tenant AND company_code=company
      AND coalesce(is_active,true) AND NOT coalesce(is_deleted,false) FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'INVALID_PURCHASE_PRODUCT'; END IF;
    base:=round(q*r,2); tax:=round(base*gst/100,2); net:=base+tax;
    IF tax>=1e10 OR net>=1e12 THEN RAISE EXCEPTION 'INVALID_PURCHASE_TOTALS'; END IF;
    subtotal:=subtotal+base; taxes:=taxes+tax;
    staged:=staged||jsonb_build_array(jsonb_build_object('id',pid,'name',coalesce(p.itname,p.name),
     'barcode',p.barcode,'q',q,'rate',r,'gst',gst,'tax',tax,'net',net,'batch',batch,'expiry',expiry));
  END LOOP;

  amount:=subtotal+taxes;
  IF subtotal>=1e12 OR taxes>=1e10 OR amount>=1e12 OR paid>amount
      OR (h->>'subtotal')::numeric IS DISTINCT FROM subtotal
      OR (h->>'gst_amount')::numeric IS DISTINCT FROM taxes
      OR (h->>'total_amount')::numeric IS DISTINCT FROM amount THEN RAISE EXCEPTION 'INVALID_PURCHASE_TOTALS'; END IF;
  INSERT INTO public.purchases (tenant_id,company_code,supplier_id,invoice_number,invoice_date,subtotal,gst_amount,
    discount_amount,round_off,total_amount,paid_amount,balance_due,tax_type,notes,status,payment_status,admin_user_id,is_deleted)
  VALUES(tenant,company,sid,invoice,invoice_day,subtotal,taxes,0,0,amount,paid,amount-paid,'Exclude',
    h->>'notes','completed',CASE WHEN paid>=amount THEN 'paid' WHEN paid>0 THEN 'partial' ELSE 'unpaid' END,actor,false)
  RETURNING id INTO purchase_id;

  FOR line IN SELECT value FROM jsonb_array_elements(staged) LOOP
    pid:=(line->>'id')::bigint; q:=(line->>'q')::numeric;
    SELECT coalesce(stock,opstock,0) INTO STRICT before_stock FROM public.products WHERE id=pid AND tenant_id=tenant AND company_code=company;
    after_stock:=before_stock+q;
    IF abs(after_stock)>=1e9 THEN RAISE EXCEPTION 'INVALID_PURCHASE_STOCK_TOTAL'; END IF;
    INSERT INTO public.purchase_items (tenant_id,company_code,purchase_id,product_id,product_name_snapshot,
      barcode_snapshot,batch_number,expiry_date,quantity,rate,gst_percent,gst_amount,discount_percent,discount_amount,total)
    VALUES(tenant,company,purchase_id,pid,line->>'name',line->>'barcode',line->>'batch',(line->>'expiry')::date,
      q,(line->>'rate')::numeric,(line->>'gst')::numeric,(line->>'tax')::numeric,0,0,(line->>'net')::numeric);
    UPDATE public.products SET stock=after_stock,updated_at=now()
     WHERE id=pid AND tenant_id=tenant AND company_code=company;
    INSERT INTO public.inventory_logs (tenant_id,company_code,product_id,old_stock,new_stock,change_qty,change_type,
      reference_id,reference_number,admin_user_id,narration)
    VALUES(tenant,company,pid,before_stock,after_stock,q,'purchase',purchase_id,invoice,actor,'Purchase receipt');
  END LOOP;
  RETURN jsonb_build_object('purchase_id',purchase_id,'item_count',jsonb_array_length(staged),'total_amount',amount);
EXCEPTION WHEN unique_violation THEN
  GET STACKED DIAGNOSTICS conflict_constraint=CONSTRAINT_NAME;
  IF conflict_constraint='purchases_supplier_fy_invoice_once' THEN
    RAISE EXCEPTION 'DUPLICATE_PURCHASE_INVOICE' USING ERRCODE='23505';
  END IF;
  RAISE;
END;
$purchase$;

-- Keep cached clients on the same guarded transaction; new clients call v2 so
-- they cannot accidentally use an old backend that would drop batch fields.
CREATE OR REPLACE FUNCTION public.create_purchase_atomic(p_payload jsonb)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
  SELECT public.create_purchase_entry_v2(p_payload);
$$;
REVOKE ALL ON FUNCTION public.create_purchase_entry_v2(jsonb),public.create_purchase_atomic(jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.create_purchase_entry_v2(jsonb),public.create_purchase_atomic(jsonb) TO authenticated;

-- Browser clients must use the atomic receive path instead of inserting rows
-- without stock movements; keep authenticated SELECT for existing reports.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, TRIGGER, REFERENCES ON public.purchases,public.purchase_items
  FROM PUBLIC,anon,authenticated;
REVOKE SELECT ON public.purchases,public.purchase_items FROM PUBLIC,anon;

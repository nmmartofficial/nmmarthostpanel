-- Apply after sale-line-snapshots.sql and product cost privacy.
-- No historical backfill. Cess requires a separate approved calculation contract.
BEGIN;
SET LOCAL lock_timeout='3s';
DO $baseline$
BEGIN
  IF md5(replace(pg_get_functiondef('nm_settlement.capture_pos_sale_line()'::regprocedure),chr(13),''))
      <> '8cb969ce1e9ccd846bfb83852aacdfbb'
    OR NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='public.order_items'::regclass
      AND tgname='capture_pos_sale_line' AND tgenabled='O') THEN
    RAISE EXCEPTION 'POS_TAX_COST_BASELINE_CHANGED';
  END IF;
END $baseline$;
CREATE TABLE nm_settlement.pos_verified_cost_basis (
  product_id bigint PRIMARY KEY REFERENCES public.products(id),
  tenant_id bigint NOT NULL, company_code text NOT NULL,
  unit_cost numeric NOT NULL CHECK(unit_cost>0 AND unit_cost<1000000000),
  verified_by bigint NOT NULL, verified_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE nm_settlement.pos_verified_cost_basis ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON nm_settlement.pos_verified_cost_basis FROM public,anon,authenticated;
CREATE FUNCTION nm_settlement.invalidate_pos_verified_cost() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF (NEW.purchase_rate,NEW.purcrate,NEW.cost_price) IS DISTINCT FROM
     (OLD.purchase_rate,OLD.purcrate,OLD.cost_price) THEN
    DELETE FROM nm_settlement.pos_verified_cost_basis WHERE product_id=NEW.product_id;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION nm_settlement.invalidate_pos_verified_cost() FROM public,anon,authenticated;
CREATE TRIGGER invalidate_pos_verified_cost AFTER UPDATE ON nm_settlement.product_costs
  FOR EACH ROW EXECUTE FUNCTION nm_settlement.invalidate_pos_verified_cost();
ALTER TABLE nm_settlement.pos_sale_line_snapshots
  ADD COLUMN hsn_code text,
  ADD COLUMN tax_kind text CHECK(tax_kind IN ('intra','inter','unknown')),
  ADD COLUMN gst_rate numeric, ADD COLUMN cess_rate numeric,
  ADD COLUMN cgst_amount numeric, ADD COLUMN sgst_amount numeric,
  ADD COLUMN igst_amount numeric, ADD COLUMN cess_amount numeric;

CREATE FUNCTION public.pos_verify_unit_cost(p_tenant_id bigint,p_company_code text,p_product_id bigint,
  p_unit_cost numeric) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor bigint;
BEGIN
  IF NOT nm_settlement.may_manage_product_cost(p_tenant_id,p_company_code) THEN
    RAISE EXCEPTION 'COST_ACCESS_DENIED'; END IF;
  SELECT a.id INTO STRICT actor FROM public.admin_users a
    WHERE a.auth_user_id=auth.uid() AND a.tenant_id=p_tenant_id AND a.company_code=p_company_code
      AND a.is_active IS TRUE AND lower(a.status)='active' AND lower(a.role) IN ('admin','super_admin');
  IF p_unit_cost IS NULL OR p_unit_cost<=0 OR p_unit_cost>=1000000000
    OR p_unit_cost::text IN ('NaN','Infinity','-Infinity') THEN RAISE EXCEPTION 'INVALID_UNIT_COST'; END IF;
  PERFORM 1 FROM public.products WHERE id=p_product_id AND tenant_id=p_tenant_id
    AND company_code=p_company_code FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'PRODUCT_UNAVAILABLE'; END IF;
  INSERT INTO nm_settlement.pos_verified_cost_basis(product_id,tenant_id,company_code,unit_cost,verified_by)
    VALUES(p_product_id,p_tenant_id,p_company_code,p_unit_cost,actor)
    ON CONFLICT(product_id) DO UPDATE SET unit_cost=excluded.unit_cost,
      verified_by=excluded.verified_by,verified_at=now();
END $$;

-- Capture master values at sale time. A private recorded cost is unverified until
-- an administrator explicitly confirms a tax-exclusive unit cost.
CREATE OR REPLACE FUNCTION nm_settlement.capture_pos_sale_line() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE o public.orders; p public.products; verified numeric; cost numeric; kind text; tax numeric; prior_tax numeric; central numeric;
BEGIN
  SELECT * INTO o FROM public.orders WHERE id=NEW.order_id AND tenant_id=NEW.tenant_id
    AND company_code=NEW.company_code AND order_type='pos_counter';
  IF NOT FOUND THEN RETURN NEW; END IF;
  SELECT * INTO STRICT p FROM public.products WHERE id=NEW.product_id AND tenant_id=NEW.tenant_id
    AND company_code=NEW.company_code;
  IF coalesce(p.cess_percent,0)<>0 OR coalesce(p.cess,0)<>0 OR coalesce(p.cess_pct,0)<>0 THEN
    RAISE EXCEPTION 'POS_CESS_REVIEW_REQUIRED'; END IF;
  IF p.gst_percent IS NULL OR p.gst_percent<0 OR p.gst_percent::text IN ('NaN','Infinity','-Infinity')
    OR NEW.gst_percent IS DISTINCT FROM p.gst_percent THEN RAISE EXCEPTION 'POS_TAX_MASTER_MISMATCH'; END IF;
  IF nullif(btrim(coalesce(nullif(p.hsn_code,''),p.hsncode)),'') IS NULL THEN
    RAISE EXCEPTION 'POS_HSN_REQUIRED'; END IF;
  kind:=CASE WHEN o.pos_seller_gstin IS NOT NULL AND o.pos_supply_state=left(o.pos_seller_gstin,2)
      AND o.igst_amount=0 THEN 'intra'
    WHEN o.pos_seller_gstin IS NOT NULL AND o.pos_supply_state IS NOT NULL
      AND o.pos_supply_state<>left(o.pos_seller_gstin,2) AND o.cgst_amount=0 AND o.sgst_amount=0
      THEN 'inter' ELSE 'unknown' END;
  tax:=NEW.gst_amount;
  SELECT coalesce(sum(cgst_amount+sgst_amount),0) INTO prior_tax
    FROM nm_settlement.pos_sale_line_snapshots WHERE order_id=NEW.order_id
      AND tenant_id=NEW.tenant_id AND company_code=NEW.company_code AND tax_kind='intra';
  central:=round((prior_tax+tax)/2,2)-round(prior_tax/2,2);
  SELECT k.unit_cost INTO verified FROM nm_settlement.pos_verified_cost_basis k
    WHERE k.product_id=p.id AND k.tenant_id=NEW.tenant_id AND k.company_code=NEW.company_code;
  SELECT coalesce(nullif(k.purchase_rate,0),nullif(k.purcrate,0),nullif(k.cost_price,0))
    INTO cost FROM nm_settlement.product_costs k WHERE k.product_id=p.id;
  INSERT INTO nm_settlement.pos_sale_line_snapshots
    (line_id,order_id,tenant_id,company_code,product_id,brand_id,category_id,subcategory_id,
     recorded_purchase_rate,cost_basis_verified,hsn_code,tax_kind,gst_rate,cess_rate,cgst_amount,sgst_amount,igst_amount,cess_amount)
    VALUES(NEW.id,NEW.order_id,NEW.tenant_id,NEW.company_code,p.id,p.brand_id,p.category_id,p.subcategory_id,
      CASE WHEN coalesce(verified,cost)>0 THEN coalesce(verified,cost) END,verified IS NOT NULL,
      coalesce(nullif(btrim(p.hsn_code),''),btrim(p.hsncode)),kind,p.gst_percent,0,CASE WHEN kind='intra' THEN central END,
      CASE WHEN kind='intra' THEN tax-central END,CASE WHEN kind='inter' THEN tax END,0);
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION nm_settlement.capture_pos_sale_line() FROM public,anon,authenticated;

CREATE FUNCTION public.pos_counter_cost_report(p_tenant_id bigint,p_company_code text,p_from date,p_to date,
  p_before bigint DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF NOT nm_settlement.may_manage_product_cost(p_tenant_id,p_company_code) THEN
    RAISE EXCEPTION 'COST_ACCESS_DENIED'; END IF;
  IF p_from IS NULL OR p_to IS NULL OR p_from>p_to OR p_to-p_from>366 THEN
    RAISE EXCEPTION 'INVALID_REPORT_DATES'; END IF;
  RETURN coalesce((SELECT jsonb_agg(to_jsonb(q) ORDER BY q.line_id DESC) FROM (
    SELECT i.id line_id,i.product_id,i.product_name,coalesce(i.quantity,i.qty) quantity,
      i.total,i.gst_amount,s.recorded_purchase_rate,s.cost_basis_verified,
      s.tax_kind,s.cess_amount,o.order_number
    FROM public.order_items i JOIN public.orders o ON o.id=i.order_id
    LEFT JOIN nm_settlement.pos_sale_line_snapshots s ON s.line_id=i.id
      AND s.tenant_id=p_tenant_id AND s.company_code=p_company_code
    WHERE o.tenant_id=p_tenant_id AND o.company_code=p_company_code AND i.tenant_id=p_tenant_id
      AND i.company_code=p_company_code AND o.order_type='pos_counter'
      AND o.payment_status IN ('paid','credit') AND coalesce(o.order_status,'') NOT IN ('cancelled','canceled','void','voided','failed')
      AND o.created_at >= (p_from::timestamp AT TIME ZONE 'Asia/Kolkata')
      AND o.created_at < ((p_to+1)::timestamp AT TIME ZONE 'Asia/Kolkata')
      AND (p_before IS NULL OR i.id<p_before)
    ORDER BY i.id DESC LIMIT 101
  ) q),'[]'::jsonb);
END $$;
CREATE FUNCTION public.pos_counter_tax_report(p_tenant_id bigint,p_company_code text,p_from date,p_to date,
  p_before bigint DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM nm_credit.manager(p_tenant_id,p_company_code);
  IF p_from IS NULL OR p_to IS NULL OR p_from>p_to OR p_to-p_from>366 THEN
    RAISE EXCEPTION 'INVALID_REPORT_DATES'; END IF;
  RETURN coalesce((SELECT jsonb_agg(to_jsonb(q) ORDER BY q.line_id DESC) FROM (
    SELECT i.id line_id,coalesce(s.hsn_code,i.hsn_code_snapshot) hsn,i.gst_percent,i.gst_amount,
      s.tax_kind,s.cgst_amount,s.sgst_amount,s.igst_amount,s.cess_amount
    FROM public.order_items i JOIN public.orders o ON o.id=i.order_id
    LEFT JOIN nm_settlement.pos_sale_line_snapshots s ON s.line_id=i.id
      AND s.tenant_id=p_tenant_id AND s.company_code=p_company_code
    WHERE o.tenant_id=p_tenant_id AND o.company_code=p_company_code AND i.tenant_id=p_tenant_id
      AND i.company_code=p_company_code AND o.order_type='pos_counter'
      AND o.payment_status IN ('paid','credit') AND coalesce(o.order_status,'') NOT IN ('cancelled','canceled','void','voided','failed')
      AND o.created_at >= (p_from::timestamp AT TIME ZONE 'Asia/Kolkata')
      AND o.created_at < ((p_to+1)::timestamp AT TIME ZONE 'Asia/Kolkata')
      AND (p_before IS NULL OR i.id<p_before)
    ORDER BY i.id DESC LIMIT 101
  ) q),'[]'::jsonb);
END $$;
REVOKE ALL ON FUNCTION public.pos_verify_unit_cost(bigint,text,bigint,numeric),
  public.pos_counter_cost_report(bigint,text,date,date,bigint),
  public.pos_counter_tax_report(bigint,text,date,date,bigint) FROM public,anon;
GRANT EXECUTE ON FUNCTION public.pos_verify_unit_cost(bigint,text,bigint,numeric),
  public.pos_counter_cost_report(bigint,text,date,date,bigint),
  public.pos_counter_tax_report(bigint,text,date,date,bigint) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;

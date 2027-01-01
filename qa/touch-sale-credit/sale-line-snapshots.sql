-- Candidate only. Apply on an isolated database after the Touch Sale credit migrations.
-- No backfill: current master data cannot establish historical costs.
BEGIN;
SET LOCAL lock_timeout='3s';
CREATE TABLE nm_settlement.pos_sale_line_snapshots (
  line_id bigint PRIMARY KEY REFERENCES public.order_items(id),
  order_id bigint NOT NULL REFERENCES public.orders(id),
  tenant_id bigint NOT NULL,
  company_code text NOT NULL,
  product_id bigint NOT NULL,
  brand_id bigint, category_id bigint, subcategory_id bigint,
  recorded_purchase_rate numeric CHECK(recorded_purchase_rate > 0),
  cost_basis_verified boolean NOT NULL DEFAULT false,
  recorded_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE nm_settlement.pos_sale_line_snapshots ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON nm_settlement.pos_sale_line_snapshots FROM public,anon,authenticated;
CREATE FUNCTION nm_settlement.capture_pos_sale_line() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.orders o WHERE o.id=NEW.order_id
    AND o.tenant_id=NEW.tenant_id AND o.company_code=NEW.company_code
    AND o.order_type='pos_counter') THEN RETURN NEW; END IF;
  INSERT INTO nm_settlement.pos_sale_line_snapshots
    (line_id,order_id,tenant_id,company_code,product_id,brand_id,category_id,subcategory_id,recorded_purchase_rate)
  SELECT NEW.id,NEW.order_id,NEW.tenant_id,NEW.company_code,p.id,p.brand_id,p.category_id,p.subcategory_id,
    CASE WHEN p.purchase_rate>0 THEN p.purchase_rate ELSE NULL END
  FROM public.products p WHERE p.id=NEW.product_id AND p.tenant_id=NEW.tenant_id
    AND p.company_code=NEW.company_code;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION nm_settlement.capture_pos_sale_line() FROM public,anon,authenticated;
CREATE TRIGGER capture_pos_sale_line AFTER INSERT ON public.order_items
  FOR EACH ROW EXECUTE FUNCTION nm_settlement.capture_pos_sale_line();
CREATE FUNCTION public.pos_sale_line_snapshots(p_tenant_id bigint,p_company_code text,p_order_id bigint)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM nm_credit.manager(p_tenant_id,p_company_code);
  RETURN COALESCE((SELECT jsonb_agg(to_jsonb(s) ORDER BY s.line_id)
    FROM nm_settlement.pos_sale_line_snapshots s WHERE s.tenant_id=p_tenant_id
      AND s.company_code=p_company_code AND s.order_id=p_order_id),'[]'::jsonb);
END $$;
REVOKE ALL ON FUNCTION public.pos_sale_line_snapshots(bigint,text,bigint) FROM public,anon;
GRANT EXECUTE ON FUNCTION public.pos_sale_line_snapshots(bigint,text,bigint) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;

-- Preserve the storefront's existing products/select=* contract.
-- Legacy fields remain present, but real NM Mart costs live only in a private table.
SET LOCAL lock_timeout='3s';
LOCK TABLE public.products IN ACCESS EXCLUSIVE MODE;
CREATE TABLE nm_settlement.product_costs (
  product_id bigint PRIMARY KEY REFERENCES public.products(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  purchase_rate numeric, purcrate numeric, cost_price numeric
);
ALTER TABLE nm_settlement.product_costs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON nm_settlement.product_costs FROM PUBLIC,anon,authenticated;

CREATE FUNCTION nm_settlement.may_manage_product_cost(t bigint,c text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT auth.uid() IS NOT NULL AND EXISTS (
   SELECT 1 FROM public.admin_users a JOIN public.companies co ON co.id=a.tenant_id AND co.company_code=a.company_code
   WHERE a.auth_user_id=auth.uid() AND a.tenant_id=t AND a.company_code=c
     AND a.is_active IS TRUE AND lower(a.status)='active' AND lower(a.role) IN ('admin','super_admin')
     AND co.is_active IS TRUE AND lower(co.status)='active'
 )
$$;
REVOKE ALL ON FUNCTION nm_settlement.may_manage_product_cost(bigint,text) FROM PUBLIC,anon,authenticated;

DO $move$
DECLARE expected bigint;
BEGIN
 IF (SELECT count(*) FROM pg_trigger WHERE tgrelid='public.products'::regclass
       AND NOT tgisinternal AND tgname IN ('trg_block_invalid_products','products_updated_at') AND tgenabled='O')<>2
 THEN RAISE EXCEPTION 'Unexpected inventory trigger baseline'; END IF;

 INSERT INTO nm_settlement.product_costs(product_id,purchase_rate,purcrate,cost_price)
  SELECT id,purchase_rate,purcrate,cost_price FROM public.products WHERE tenant_id=1 AND company_code='NMM001';
 GET DIAGNOSTICS expected=ROW_COUNT;
 IF expected=0 OR EXISTS (
   SELECT 1 FROM public.products p LEFT JOIN nm_settlement.product_costs k ON k.product_id=p.id
   WHERE p.tenant_id=1 AND p.company_code='NMM001' AND
      (k.product_id IS NULL OR (p.purchase_rate,p.purcrate,p.cost_price) IS DISTINCT FROM (k.purchase_rate,k.purcrate,k.cost_price))
 ) THEN RAISE EXCEPTION 'Purchase cost copy did not reconcile'; END IF;
 -- This transaction holds the table lock; only these cost fields are changed.
 ALTER TABLE public.products DISABLE TRIGGER trg_block_invalid_products;
 ALTER TABLE public.products DISABLE TRIGGER products_updated_at;
 UPDATE public.products SET purchase_rate=NULL,purcrate=NULL,cost_price=NULL
   WHERE tenant_id=1 AND company_code='NMM001';
 ALTER TABLE public.products ENABLE TRIGGER products_updated_at;
 ALTER TABLE public.products ENABLE TRIGGER trg_block_invalid_products;
 IF EXISTS(SELECT 1 FROM public.products WHERE tenant_id=1 AND company_code='NMM001'
     AND (purchase_rate IS NOT NULL OR purcrate IS NOT NULL OR cost_price IS NOT NULL))
 THEN RAISE EXCEPTION 'Purchase cost masking incomplete'; END IF;
END $move$;

CREATE FUNCTION nm_settlement.capture_product_cost()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE own boolean:=new.tenant_id=1 AND new.company_code='NMM001'; can_write boolean;
  version text:=coalesce(nullif(current_setting('request.headers',true),''),'{}')::jsonb->>'x-client-info';
BEGIN
 IF TG_OP='UPDATE' AND (old.tenant_id=1 AND old.company_code='NMM001') AND
     (new.tenant_id,new.company_code,new.id) IS DISTINCT FROM (old.tenant_id,old.company_code,old.id)
 THEN RAISE EXCEPTION 'Product cost store scope cannot change' USING ERRCODE='42501'; END IF;
 IF own IS NOT TRUE THEN RETURN new; END IF;
 -- Default zero is present on legacy INSERT. Ignore it for non-cost roles; do not change private history.
 IF new.purchase_rate IS NOT NULL OR new.purcrate IS NOT NULL OR new.cost_price IS NOT NULL THEN
   can_write:=nm_settlement.may_manage_product_cost(new.tenant_id,new.company_code);
   IF NOT can_write AND (coalesce(new.purchase_rate,0)<>0 OR coalesce(new.purcrate,0)<>0 OR coalesce(new.cost_price,0)<>0)
   THEN RAISE EXCEPTION 'Purchase rate is restricted to store admins' USING ERRCODE='42501'; END IF;
   IF can_write AND version IS DISTINCT FROM 'nm-private-cost-v1' AND
      (coalesce(new.purchase_rate,0)<>0 OR coalesce(new.purcrate,0)<>0 OR coalesce(new.cost_price,0)<>0)
   THEN RAISE EXCEPTION 'Refresh Item Master before changing private product costs'; END IF;
   IF can_write AND version='nm-private-cost-v1' THEN
     INSERT INTO nm_settlement.product_costs AS k(product_id,purchase_rate,purcrate,cost_price)
       VALUES(new.id,new.purchase_rate,new.purcrate,new.cost_price)
       ON CONFLICT(product_id) DO UPDATE SET
       purchase_rate=coalesce(excluded.purchase_rate,k.purchase_rate),
       purcrate=coalesce(excluded.purcrate,k.purcrate),
       cost_price=coalesce(excluded.cost_price,k.cost_price);
   END IF;
 END IF;
 new.purchase_rate:=NULL; new.purcrate:=NULL; new.cost_price:=NULL;
 RETURN new;
END $$;
REVOKE ALL ON FUNCTION nm_settlement.capture_product_cost() FROM PUBLIC,anon,authenticated;
-- Name sorts after the existing tenant-injection and product validation triggers.
CREATE TRIGGER zzz_nm_protect_product_cost BEFORE INSERT OR UPDATE ON public.products
 FOR EACH ROW EXECUTE FUNCTION nm_settlement.capture_product_cost();
ALTER TABLE public.products ADD CONSTRAINT nmm001_product_cost_is_private CHECK (
  tenant_id IS DISTINCT FROM 1 OR company_code IS DISTINCT FROM 'NMM001'
  OR (purchase_rate IS NULL AND purcrate IS NULL AND cost_price IS NULL)
);

CREATE FUNCTION public.nm_admin_product_costs(p_tenant bigint,p_company text,p_ids bigint[])
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF p_tenant IS DISTINCT FROM 1 OR p_company IS DISTINCT FROM 'NMM001'
    OR NOT nm_settlement.may_manage_product_cost(p_tenant,p_company)
    OR coalesce(cardinality(p_ids),0) NOT BETWEEN 1 AND 500 THEN RETURN '[]'::jsonb; END IF;
 RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('id',p.id::text,'purchase_rate',k.purchase_rate,
   'purcrate',k.purcrate,'cost_price',k.cost_price)),'[]')
   FROM public.products p JOIN nm_settlement.product_costs k ON k.product_id=p.id
   WHERE p.tenant_id=p_tenant AND p.company_code=p_company AND p.id=ANY(p_ids));
END $$;
REVOKE ALL ON FUNCTION public.nm_admin_product_costs(bigint,text,bigint[]) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.nm_admin_product_costs(bigint,text,bigint[]) TO authenticated;

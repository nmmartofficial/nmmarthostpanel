-- Apply in a single transaction. Do not edit customer checkout or grant new RPC privileges.
SET LOCAL lock_timeout = '3s';

DO $migration$
DECLARE
  ddl text := pg_get_functiondef('nm_settlement.place_pos_order_v2(jsonb)'::regprocedure);
  check_old constant text := 'IF v_stock < v_quantity THEN';
  update_old constant text := $old$    UPDATE public.products
       SET stock=stock-v_quantity,updated_at=NOW()
     WHERE id=v_product_id AND tenant_id=v_tenant_id AND company_code=v_company_code
       AND stock>=v_quantity AND is_active AND COALESCE(is_deleted,false)=false
     RETURNING stock INTO v_updated_stock;
    IF NOT FOUND THEN RAISE EXCEPTION 'INSUFFICIENT_STOCK'; END IF;$old$;
  update_new constant text := $new$    IF v_tenant_id = 1 AND v_company_code = 'NMM001' THEN
      PERFORM pg_catalog.set_config('nm_settlement.counter_stock_product',v_product_id::text,true);
    END IF;
    UPDATE public.products
       SET stock=stock-v_quantity,updated_at=NOW()
     WHERE id=v_product_id AND tenant_id=v_tenant_id AND company_code=v_company_code
       AND (stock>=v_quantity OR (v_tenant_id=1 AND v_company_code='NMM001'))
       AND is_active AND COALESCE(is_deleted,false)=false
     RETURNING stock INTO v_updated_stock;
    IF NOT FOUND THEN RAISE EXCEPTION 'INSUFFICIENT_STOCK'; END IF;
    IF v_tenant_id = 1 AND v_company_code = 'NMM001' THEN
      PERFORM pg_catalog.set_config('nm_settlement.counter_stock_product','',true);
    END IF;$new$;
BEGIN
  IF md5(ddl) <> '656b5cd7bb5ab43703ae8a7b4f9c8aad'
       OR strpos(ddl,check_old)=0 OR strpos(ddl,update_old)=0 THEN
    RAISE EXCEPTION 'POS stock baseline differs; stop before modifying live checkout';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger WHERE tgrelid='public.products'::regclass
      AND tgname='trg_block_invalid_products' AND tgfoid='public.block_invalid_products()'::regprocedure
      AND tgenabled IN ('O','A')
  ) THEN RAISE EXCEPTION 'Product validation trigger baseline differs'; END IF;
  ddl := replace(ddl,check_old,
    'IF v_stock < v_quantity AND NOT (v_tenant_id=1 AND v_company_code=''NMM001'') THEN');
  EXECUTE replace(ddl,update_old,update_new);
END
$migration$;

-- The old table CHECK could not distinguish a counter sale from other stock changes.
-- Preserve rejection of negatives everywhere else. Allow receiving/returning stock
-- against a deficit, even when the positive movement does not reach zero yet.
CREATE OR REPLACE FUNCTION public.block_invalid_products()
RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $guard$
BEGIN
  IF NULLIF(btrim(NEW.hsn_code), '') IS NULL OR btrim(NEW.hsn_code)='0'
     OR NEW.stock IS NULL OR NEW.gst IS NULL THEN
    RETURN NULL;
  END IF;
  IF NEW.stock < 0 THEN
    IF TG_OP <> 'UPDATE' THEN RETURN NULL; END IF;
    IF NEW.tenant_id IS DISTINCT FROM 1 OR NEW.company_code IS DISTINCT FROM 'NMM001'
       OR OLD.tenant_id IS DISTINCT FROM NEW.tenant_id OR OLD.company_code IS DISTINCT FROM NEW.company_code
       OR OLD.id IS DISTINCT FROM NEW.id THEN
      RAISE EXCEPTION 'Stock must not go below zero' USING ERRCODE='23514';
    END IF;
    IF NEW.stock < OLD.stock AND NOT (
      current_user = 'postgres'
      AND COALESCE(pg_catalog.current_setting('nm_settlement.counter_stock_product',true),'') = NEW.id::text
    ) THEN
      RAISE EXCEPTION 'Only Touch Sale can make stock more negative' USING ERRCODE='23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$guard$;

ALTER TABLE public.products DROP CONSTRAINT chk_stock_nonneg;

-- Admin reports also need the normalized lines from the new POS engine.
-- The existing order_items tenant policy is left intact.
CREATE POLICY nm_touch_sale_report_staff_lines ON public.order_items
FOR SELECT TO authenticated USING (
  tenant_id=1 AND company_code='NMM001'
  AND nm_access.is_admin(tenant_id,company_code::text)
  AND EXISTS (
    SELECT 1 FROM public.orders o
    WHERE o.id=order_items.order_id AND o.tenant_id=order_items.tenant_id
      AND o.company_code=order_items.company_code AND o.order_type='pos_counter'
  )
);

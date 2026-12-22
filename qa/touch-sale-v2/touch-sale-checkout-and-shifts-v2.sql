-- Staged candidate only. One transaction: shift scope, private atomic retry path, receipt-aware close.
BEGIN;
-- Component: touch-sale-shift-scope.sql
-- Candidate only: validate isolated and use reviewed operations approval before production.
-- No history rewrite. Abort atomically if any shift, movement or linked bill exists.
-- Apply alongside reviewed POS checkout repair; this migration does not repair checkout.
-- Return RPCs, order schema, movement IDs and primary shift IDs are unchanged.

set local search_path = pg_catalog;
set local lock_timeout = '3s';
set local statement_timeout = '15s';
lock table public.pos_cashier_shifts in access exclusive mode;
do $upgrade$
declare
  routine record;
  seen integer := 0;
  ddl text;
  staff_rule constant text := 'AND admin_user.tenant_id = p_tenant_id';
  company_rule constant text := $scope$
     AND EXISTS (
       SELECT 1 FROM public.companies c
        WHERE c.id = p_tenant_id AND c.company_code = p_company_code
          AND c.is_active IS TRUE AND LOWER(COALESCE(c.status, '')) = 'active'
     )$scope$;
  order_rule constant text := 'order_row.cashier_shift_id = v_shift.id';
  order_scope constant text := $scope$
         AND order_row.tenant_id = v_shift.tenant_id
         AND order_row.company_code = v_shift.company_code$scope$;
  new_signature text;
begin
  if exists(select 1 from public.pos_cashier_shifts)
    or exists(select 1 from public.pos_cashier_shift_movements)
    or exists(select 1 from public.orders where cashier_shift_id is not null) then
    raise exception 'Shift history requires a verified tenant mapping';
  end if;
  if (select count(*) from pg_attribute where attrelid in ('public.admin_users'::regclass,'public.orders'::regclass)
      and attname='tenant_id' and atttypid='bigint'::regtype and not attisdropped) <> 2
    or not exists(select 1 from pg_attribute where attrelid='public.pos_cashier_shifts'::regclass
      and attname='tenant_id' and atttypid='uuid'::regtype and not attisdropped)
  then raise exception 'Unexpected tenant schema'; end if;
  alter table public.pos_cashier_shifts alter column tenant_id type bigint using null::bigint;
  for routine in
    select p.oid, p.proname, p.proowner, p.prosecdef, p.proargnames,
      pg_get_functiondef(p.oid) as definition, oidvectortypes(p.proargtypes) as args
    from pg_proc p where p.pronamespace='public'::regnamespace and p.proname in
      ('pos_cashier_shift_current','pos_cashier_shift_open','pos_cashier_shift_record_movement','pos_cashier_shift_close')
  loop
    if pg_get_userbyid(routine.proowner) <> current_user or not routine.prosecdef
      or not has_function_privilege('authenticated',routine.oid,'EXECUTE')
      or has_function_privilege('anon',routine.oid,'EXECUTE')
    then raise exception 'Review owner and grants for %',routine.proname; end if;
    ddl := replace(routine.definition,'p_tenant_id uuid','p_tenant_id bigint');
    if ddl=routine.definition or strpos(ddl,staff_rule)=0 then
      raise exception 'Unexpected tenant authorization in %',routine.proname;
    end if;
    ddl := replace(ddl,staff_rule,staff_rule||company_rule);
    if routine.proname in ('pos_cashier_shift_record_movement','pos_cashier_shift_close') then
      if strpos(ddl,order_rule)=0 then raise exception 'Unexpected order scope in %',routine.proname; end if;
      ddl := replace(ddl,order_rule,order_rule||order_scope);
    end if;
    select string_agg(case when routine.proargnames[i]='p_tenant_id' then 'bigint' else arg end,', ' order by i)
      into new_signature from unnest(string_to_array(routine.args,', ')) with ordinality as a(arg,i);
    execute format('drop function public.%I(%s)',routine.proname,routine.args);
    execute ddl;
    execute format('revoke all on function public.%I(%s) from public,anon',routine.proname,new_signature);
    execute format('grant execute on function public.%I(%s) to authenticated',routine.proname,new_signature);
    seen := seen+1;
  end loop;
  if seen<>4 then raise exception 'Expected four shift routines'; end if;
end $upgrade$;
notify pgrst,'reload schema';

-- Component: pos-checkout-v2.sql
-- Staged Touch Sale step 2. No changes to public.place_order_atomic or other order callers.
-- Verify AppHost or test clone column compatibility; never apply to a live system as a test.

CREATE SCHEMA IF NOT EXISTS nm_settlement;
REVOKE ALL ON SCHEMA nm_settlement FROM public,anon,authenticated;
CREATE TABLE IF NOT EXISTS nm_settlement.receipts (
 tenant text not null, company text not null, request_id text not null, actor uuid not null,
 request_digest bytea not null, order_id bigint unique, cash numeric(16,2) not null,
 upi numeric(16,2) not null, card numeric(16,2) not null, created_at timestamptz not null default now(),
 primary key (tenant,company,request_id));
ALTER TABLE nm_settlement.receipts ADD COLUMN IF NOT EXISTS cashier_admin_user_id bigint;
ALTER TABLE nm_settlement.receipts ADD COLUMN IF NOT EXISTS abandoned boolean NOT NULL DEFAULT false;
ALTER TABLE nm_settlement.receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON nm_settlement.receipts FROM public,anon,authenticated;

-- Preserve legacy override table/grants/UUID approvals. No assumed UUID mapping.
CREATE TABLE IF NOT EXISTS nm_settlement.pos_override_approvals (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), auth_user_id uuid NOT NULL,
 admin_user_id bigint NOT NULL REFERENCES public.admin_users(id), tenant_id bigint NOT NULL REFERENCES public.companies(id),
 company_code text NOT NULL, action_type text NOT NULL CHECK(action_type IN ('price_override','high_discount_pct','high_discount_flat','void_sale')),
 product_id bigint, original_value numeric, requested_value numeric, reason text NOT NULL, remarks text,
 status text NOT NULL DEFAULT 'approved' CHECK(status IN ('approved','consumed','revoked')),
 expires_at timestamptz NOT NULL DEFAULT now()+interval '10 minutes', order_id bigint REFERENCES public.orders(id),
 consumed_at timestamptz, created_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE nm_settlement.pos_override_approvals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON nm_settlement.pos_override_approvals FROM public,anon,authenticated;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='20s';
DO $$
BEGIN
 IF NOT EXISTS(SELECT FROM pg_catalog.pg_attribute WHERE attrelid='public.pos_cashier_shifts'::regclass AND attname='tenant_id' AND atttypid='bigint'::regtype AND NOT attisdropped)
  THEN RAISE EXCEPTION 'Apply and verify the bigint shift migration before checkout v2'; END IF;
END $$;
CREATE OR REPLACE FUNCTION nm_settlement.place_pos_order_v2(p_payload jsonb)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_header JSONB := COALESCE(p_payload->'order_header', '{}'::JSONB);
  v_item JSONB;
  v_line JSONB;
  v_prepared_lines JSONB := '[]'::JSONB;
  v_candidates JSONB := '[]'::JSONB;
  v_candidate_items JSONB;
  v_best_promotion JSONB;
  v_promotion JSONB := p_payload->'promotion';
  v_product public.products%ROWTYPE;
  v_admin public.admin_users%ROWTYPE;
  v_coupon public.coupons%ROWTYPE;
  v_offer RECORD;
  v_product_id BIGINT;
  v_customer_id BIGINT;
  v_order_id BIGINT;
  v_tenant_id BIGINT;
  v_company_code TEXT;
  v_gst_mode TEXT;
  v_gst_config_count BIGINT;
  v_quantity NUMERIC;
  v_stock NUMERIC;
  v_updated_stock NUMERIC;
  v_rate NUMERIC;
  v_base_rate NUMERIC;
  v_gst_percent NUMERIC;
  v_subtotal NUMERIC := 0;
  v_client_subtotal NUMERIC;
  v_delivery_charge NUMERIC := 0;
  v_delivery_percent NUMERIC := 0;
  v_manual_type TEXT;
  v_manual_value NUMERIC := 0;
  v_manual_discount NUMERIC := 0;
  v_points_discount NUMERIC := 0;
  v_promotion_discount NUMERIC := 0;
  v_total_discount NUMERIC := 0;
  v_global_discount NUMERIC := 0;
  v_total_gst NUMERIC := 0;
  v_client_total_gst NUMERIC;
  v_raw_total NUMERIC;
  v_expected_total NUMERIC;
  v_expected_round_off NUMERIC;
  v_client_total NUMERIC;
  v_client_round_off NUMERIC;
  v_payment_amount NUMERIC;
  v_coupon_code TEXT;
  v_target_type TEXT;
  v_target_id TEXT;
  v_offer_type TEXT;
  v_discount_value NUMERIC;
  v_minimum NUMERIC;
  v_maximum NUMERIC;
  v_buy_qty NUMERIC;
  v_get_qty NUMERIC;
  v_eligible_total NUMERIC;
  v_candidate_discount NUMERIC;
  v_line_discount NUMERIC;
  v_allocated_discount NUMERIC;
  v_allocated_so_far NUMERIC;
  v_after_promotion NUMERIC;
  v_remaining_gross NUMERIC;
  v_net_amount NUMERIC;
  v_taxable_amount NUMERIC;
  v_line_gst NUMERIC;
  v_line_count BIGINT;
  v_line_index BIGINT;
  v_used_count BIGINT;
  v_usage_count BIGINT;
  v_customer_usage_count BIGINT;
  v_approval_id UUID;
  v_approval_ids UUID[] := ARRAY[]::UUID[];
  v_price_override_id UUID;
  v_discount_override_id UUID;
  v_payment_method TEXT;
  v_target_matches BOOLEAN;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'POS_AUTHENTICATION_REQUIRED';
  END IF;

  IF jsonb_typeof(p_payload->'items') IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'POS_CART_EMPTY';
  END IF;
  IF jsonb_array_length(p_payload->'items') = 0 THEN
    RAISE EXCEPTION 'POS_CART_EMPTY';
  END IF;

  v_tenant_id := NULLIF(v_header->>'tenant_id', '')::BIGINT;
  v_company_code := NULLIF(BTRIM(v_header->>'company_code'), '');
  IF v_tenant_id IS NULL OR v_company_code IS NULL THEN
    RAISE EXCEPTION 'POS_STORE_SCOPE_REQUIRED';
  END IF;

  SELECT *
    INTO v_admin
    FROM public.admin_users AS admin_user
   WHERE admin_user.auth_user_id = auth.uid()
     AND admin_user.tenant_id = v_tenant_id
     AND admin_user.company_code = v_company_code
     AND admin_user.is_active IS TRUE
     AND LOWER(COALESCE(admin_user.status, '')) = 'active';

  IF NOT FOUND OR v_admin.id IS DISTINCT FROM NULLIF(v_header->>'cashier_admin_user_id', '')::BIGINT THEN
    RAISE EXCEPTION 'POS_CASHIER_NOT_AUTHORIZED_FOR_STORE';
  END IF;

  SELECT COUNT(*), MAX(config.value)
    INTO v_gst_config_count, v_gst_mode
    FROM public.app_config AS config
   WHERE config.tenant_id = v_tenant_id
     AND config.company_code = v_company_code
     AND config.key = 'pos_gst_pricing_mode'
     AND config.is_active IS TRUE;

  IF v_gst_config_count <> 1 OR LOWER(BTRIM(COALESCE(v_gst_mode, ''))) <> 'inclusive' THEN
    RAISE EXCEPTION 'POS_GST_CONFIGURATION_REQUIRED';
  END IF;
  v_gst_mode := LOWER(BTRIM(v_gst_mode));

  v_payment_method := LOWER(COALESCE(v_header->>'payment_method', 'cash'));
  IF v_payment_method NOT IN ('cash', 'upi', 'card', 'wallet', 'credit', 'mixed') THEN
    RAISE EXCEPTION 'INVALID_PAYMENT_METHOD';
  END IF;

  v_customer_id := NULLIF(v_header->>'user_id', '')::BIGINT;
  IF v_customer_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
      FROM public.users AS customer
     WHERE customer.id = v_customer_id
       AND customer.tenant_id = v_tenant_id
       AND customer.company_code = v_company_code
       AND customer.is_active IS TRUE
  ) THEN
    RAISE EXCEPTION 'POS_CUSTOMER_NOT_FOUND_IN_STORE';
  END IF;

  PERFORM product.id FROM public.products product
   WHERE product.tenant_id=v_tenant_id AND product.company_code=v_company_code
     AND product.id IN (SELECT NULLIF(item->>'product_id','')::bigint
                          FROM jsonb_array_elements(p_payload->'items') AS items(item))
   ORDER BY product.id FOR UPDATE;

  FOR v_item IN
    SELECT item
      FROM jsonb_array_elements(p_payload->'items') AS items(item)
  LOOP
    v_product_id := NULLIF(v_item->>'product_id', '')::BIGINT;
    v_quantity := NULLIF(v_item->>'quantity', '')::NUMERIC;
    v_rate := NULLIF(v_item->>'rate', '')::NUMERIC;

    IF v_product_id IS NULL OR v_quantity IS NULL OR v_quantity <= 0
       OR v_rate IS NULL OR v_rate < 0
       OR v_quantity::TEXT IN ('NaN', 'Infinity', '-Infinity')
       OR v_rate::TEXT IN ('NaN', 'Infinity', '-Infinity') THEN
      RAISE EXCEPTION 'INVALID_POS_ITEM';
    END IF;

    IF EXISTS (
      SELECT 1
        FROM jsonb_array_elements(v_prepared_lines) AS existing(line)
       WHERE existing.line->>'product_id' = v_product_id::TEXT
    ) THEN
      RAISE EXCEPTION 'DUPLICATE_POS_PRODUCT_LINE';
    END IF;

    SELECT *
      INTO v_product
      FROM public.products AS product
     WHERE product.id = v_product_id
       AND product.tenant_id = v_tenant_id
       AND product.company_code = v_company_code
     FOR UPDATE;

    IF NOT FOUND OR v_product.is_active IS NOT TRUE OR v_product.is_deleted IS TRUE THEN
      RAISE EXCEPTION 'POS_PRODUCT_NOT_FOUND_IN_STORE';
    END IF;

    v_stock := COALESCE(v_product.stock, 0);
    IF v_stock < v_quantity THEN
      RAISE EXCEPTION 'INSUFFICIENT_STOCK';
    END IF;

    v_base_rate := CASE
      WHEN v_product.onlinerate IS NOT NULL AND v_product.onlinerate <> 0
        THEN v_product.onlinerate
      WHEN v_product.sale_rate IS NOT NULL THEN v_product.sale_rate
      WHEN v_product.onlinerate = 0 THEN 0
      ELSE NULL
    END;
    IF v_base_rate IS NULL THEN
      RAISE EXCEPTION 'POS_PRODUCT_PRICE_REQUIRED';
    END IF;

    v_price_override_id := NULLIF(v_item->>'override_approval_id', '')::UUID;
    IF ABS(v_rate - v_base_rate) > 0.01 OR v_price_override_id IS NOT NULL THEN
      IF v_price_override_id IS NULL OR NOT EXISTS (
        SELECT 1
          FROM nm_settlement.pos_override_approvals AS approval
         WHERE approval.id = v_price_override_id
           AND approval.auth_user_id = auth.uid()
           AND approval.tenant_id = v_tenant_id
           AND approval.company_code = v_company_code
           AND approval.action_type = 'price_override'
           AND approval.product_id = v_product_id
           AND ABS(approval.original_value - v_base_rate) <= 0.01
           AND ABS(approval.requested_value - v_rate) <= 0.01
           AND approval.status = 'approved'
           AND approval.expires_at > NOW()
      ) THEN
        RAISE EXCEPTION 'POS_PRICE_OVERRIDE_APPROVAL_REQUIRED';
      END IF;
      v_approval_ids := array_append(v_approval_ids, v_price_override_id);
    END IF;

    v_gst_percent := v_product.gst_percent;
    IF v_gst_percent IS NULL OR v_gst_percent < 0
       OR v_gst_percent::TEXT IN ('NaN', 'Infinity', '-Infinity') THEN
      RAISE EXCEPTION 'POS_GST_RATE_REQUIRED';
    END IF;

    v_subtotal := v_subtotal + (v_rate * v_quantity);
    v_prepared_lines := v_prepared_lines || jsonb_build_array(jsonb_build_object(
      'product_id', v_product_id,
      'product_name', COALESCE(NULLIF(v_product.name, ''), 'Product'),
      'quantity', v_quantity,
      'rate', v_rate,
      'gst_percent', v_gst_percent,
      'gross', v_rate * v_quantity,
      'category_id', v_product.category_id,
      'subcategory_id', v_product.subcategory_id,
      'hsn_code', v_product.hsn_code
    ));
  END LOOP;

  v_client_subtotal := NULLIF(v_header->>'subtotal', '')::NUMERIC;
  IF v_client_subtotal IS NULL OR ABS(v_client_subtotal - v_subtotal) > 0.01 THEN
    RAISE EXCEPTION 'POS_SUBTOTAL_MISMATCH';
  END IF;

  v_delivery_percent := COALESCE(
    NULLIF(v_header->>'delivery_charge_percent', '')::NUMERIC,
    0
  );
  v_delivery_charge := v_subtotal * v_delivery_percent / 100;
  IF v_delivery_percent < 0
     OR v_delivery_percent::TEXT IN ('NaN', 'Infinity', '-Infinity')
     OR ABS(
       COALESCE(NULLIF(v_header->>'delivery_charge', '')::NUMERIC, 0)
       - ROUND(v_delivery_charge, 2)
     ) > 0.01 THEN
    RAISE EXCEPTION 'INVALID_POS_DELIVERY_CHARGE';
  END IF;

  v_manual_type := LOWER(COALESCE(v_header->>'manual_discount_type', ''));
  v_manual_value := COALESCE(NULLIF(v_header->>'manual_discount_value', '')::NUMERIC, 0);
  IF v_manual_value < 0
     OR v_manual_value::TEXT IN ('NaN', 'Infinity', '-Infinity') THEN
    RAISE EXCEPTION 'INVALID_POS_MANUAL_DISCOUNT';
  END IF;
  IF v_manual_type IN ('percentage', 'percent') THEN
    IF v_manual_value > 100 THEN
      RAISE EXCEPTION 'INVALID_POS_MANUAL_DISCOUNT';
    END IF;
    v_manual_discount := v_subtotal * v_manual_value / 100;
  ELSIF v_manual_type IN ('flat', 'fixed') THEN
    IF v_manual_value > v_subtotal THEN
      RAISE EXCEPTION 'INVALID_POS_MANUAL_DISCOUNT';
    END IF;
    v_manual_discount := v_manual_value;
  ELSIF v_manual_type = '' AND v_manual_value = 0 THEN
    v_manual_discount := 0;
  ELSE
    RAISE EXCEPTION 'INVALID_POS_MANUAL_DISCOUNT';
  END IF;

  v_points_discount := COALESCE(NULLIF(v_header->>'points_discount', '')::NUMERIC, 0);
  IF v_points_discount <> 0 THEN
    RAISE EXCEPTION 'POS_POINTS_REDEMPTION_NOT_AUTHORIZED';
  END IF;

  v_coupon_code := UPPER(BTRIM(COALESCE(p_payload->>'coupon_code', '')));
  IF v_coupon_code <> '' THEN
    SELECT *
      INTO v_coupon
      FROM public.coupons AS coupon
     WHERE UPPER(coupon.code) = v_coupon_code
       AND coupon.tenant_id = v_tenant_id
       AND coupon.company_code = v_company_code
     FOR UPDATE;

    IF NOT FOUND OR v_coupon.is_active IS NOT TRUE
       OR (NULLIF(v_coupon.valid_from::TEXT, '')::DATE > CURRENT_DATE)
       OR (NULLIF(v_coupon.valid_to::TEXT, '')::DATE < CURRENT_DATE)
       OR COALESCE(v_coupon.min_order_amount, 0) > v_subtotal THEN
      RAISE EXCEPTION 'POS_COUPON_NOT_ELIGIBLE';
    END IF;

    SELECT COUNT(*)
      INTO v_usage_count
      FROM public.orders AS existing_order
     WHERE existing_order.tenant_id = v_tenant_id
       AND existing_order.company_code = v_company_code
       AND existing_order.coupon_id = v_coupon.id;
    v_used_count := GREATEST(COALESCE(v_coupon.used_count, 0), v_usage_count);
    IF v_coupon.usage_limit IS NOT NULL AND v_coupon.usage_limit > 0
       AND v_used_count >= v_coupon.usage_limit THEN
      RAISE EXCEPTION 'POS_COUPON_USAGE_LIMIT_REACHED';
    END IF;

    IF v_coupon.per_user_limit IS NOT NULL AND v_coupon.per_user_limit > 0 THEN
      IF v_customer_id IS NULL THEN
        RAISE EXCEPTION 'POS_COUPON_CUSTOMER_REQUIRED';
      END IF;
      SELECT COUNT(*)
        INTO v_customer_usage_count
        FROM public.orders AS existing_order
       WHERE existing_order.tenant_id = v_tenant_id
         AND existing_order.company_code = v_company_code
         AND existing_order.coupon_id = v_coupon.id
         AND existing_order.user_id = v_customer_id;
      IF v_customer_usage_count >= v_coupon.per_user_limit THEN
        RAISE EXCEPTION 'POS_COUPON_CUSTOMER_LIMIT_REACHED';
      END IF;
    END IF;

    v_target_type := LOWER(COALESCE(v_coupon.applies_to, 'all'));
    v_target_id := v_coupon.applies_to_id::TEXT;
    v_eligible_total := 0;
    FOR v_line IN SELECT line FROM jsonb_array_elements(v_prepared_lines) AS lines(line)
    LOOP
      v_target_matches := v_target_type IN ('', 'all')
        OR (v_target_type IN ('product', 'products', 'item')
            AND v_line->>'product_id' = v_target_id)
        OR (v_target_type IN ('category', 'categories')
            AND v_line->>'category_id' = v_target_id)
        OR (v_target_type IN ('subcategory', 'subcategories')
            AND v_line->>'subcategory_id' = v_target_id);
      IF v_target_matches THEN
        v_eligible_total := v_eligible_total + (v_line->>'gross')::NUMERIC;
      END IF;
    END LOOP;

    IF v_eligible_total <= 0 THEN
      RAISE EXCEPTION 'POS_COUPON_HAS_NO_ELIGIBLE_ITEMS';
    END IF;

    v_discount_value := COALESCE(v_coupon.discount_value, 0);
    v_offer_type := LOWER(COALESCE(v_coupon.discount_type, ''));
    IF v_discount_value <= 0 THEN
      RAISE EXCEPTION 'POS_COUPON_INVALID_DISCOUNT';
    ELSIF v_offer_type IN ('percentage', 'percent', 'percentage_discount') THEN
      IF v_discount_value > 100 THEN
        RAISE EXCEPTION 'POS_COUPON_INVALID_DISCOUNT';
      END IF;
      v_candidate_discount := v_eligible_total * v_discount_value / 100;
    ELSIF v_offer_type IN ('flat', 'fixed', 'amount') THEN
      v_candidate_discount := v_discount_value;
    ELSE
      RAISE EXCEPTION 'POS_COUPON_UNSUPPORTED_DISCOUNT';
    END IF;
    IF COALESCE(v_coupon.max_discount, 0) > 0 THEN
      v_candidate_discount := LEAST(v_candidate_discount, v_coupon.max_discount);
    END IF;
    v_candidate_discount := ROUND(LEAST(v_eligible_total, v_candidate_discount), 2);

    v_candidate_items := '{}'::JSONB;
    v_allocated_so_far := 0;
    v_line_index := 0;
    SELECT COUNT(*)
      INTO v_line_count
      FROM jsonb_array_elements(v_prepared_lines) AS lines(line)
     WHERE (v_target_type IN ('', 'all')
        OR (v_target_type IN ('product', 'products', 'item')
            AND line->>'product_id' = v_target_id)
        OR (v_target_type IN ('category', 'categories')
            AND line->>'category_id' = v_target_id)
        OR (v_target_type IN ('subcategory', 'subcategories')
            AND line->>'subcategory_id' = v_target_id));

    FOR v_line IN SELECT line FROM jsonb_array_elements(v_prepared_lines) AS lines(line)
    LOOP
      v_target_matches := v_target_type IN ('', 'all')
        OR (v_target_type IN ('product', 'products', 'item')
            AND v_line->>'product_id' = v_target_id)
        OR (v_target_type IN ('category', 'categories')
            AND v_line->>'category_id' = v_target_id)
        OR (v_target_type IN ('subcategory', 'subcategories')
            AND v_line->>'subcategory_id' = v_target_id);
      IF v_target_matches THEN
        v_line_index := v_line_index + 1;
        IF v_line_index = v_line_count THEN
          v_allocated_discount := ROUND(v_candidate_discount - v_allocated_so_far, 2);
        ELSE
          v_allocated_discount := ROUND(
            v_candidate_discount * (v_line->>'gross')::NUMERIC / v_eligible_total,
            2
          );
        END IF;
        v_allocated_discount := LEAST(
          (v_line->>'gross')::NUMERIC,
          GREATEST(0, v_allocated_discount)
        );
        v_allocated_so_far := v_allocated_so_far + v_allocated_discount;
        v_candidate_items := jsonb_set(
          v_candidate_items,
          ARRAY[v_line->>'product_id'],
          to_jsonb(v_allocated_discount),
          TRUE
        );
      END IF;
    END LOOP;

    IF v_candidate_discount > 0 THEN
      v_candidates := v_candidates || jsonb_build_array(jsonb_build_object(
        'kind', 'coupon',
        'id', v_coupon.id::TEXT,
        'discount_amount', v_allocated_so_far,
        'item_discounts', v_candidate_items
      ));
    END IF;
  END IF;

  FOR v_offer IN
    SELECT offer.*
      FROM public.offers_master AS offer
     WHERE offer.tenant_id = v_tenant_id
       AND offer.company_code = v_company_code
       AND offer.is_active IS TRUE
       AND (NULLIF(offer.valid_from::TEXT, '') IS NULL
            OR NULLIF(offer.valid_from::TEXT, '')::DATE <= CURRENT_DATE)
       AND (NULLIF(offer.valid_to::TEXT, '') IS NULL
            OR NULLIF(offer.valid_to::TEXT, '')::DATE >= CURRENT_DATE)
       AND COALESCE(offer.min_order_amount, 0) <= v_subtotal
     ORDER BY offer.id
  LOOP
    v_target_type := LOWER(COALESCE(v_offer.applies_to_type, 'all'));
    v_target_id := v_offer.applies_to_id::TEXT;
    v_eligible_total := 0;
    v_candidate_discount := 0;
    v_candidate_items := '{}'::JSONB;
    v_offer_type := LOWER(COALESCE(v_offer.offer_type, ''));
    v_discount_value := COALESCE(v_offer.discount_value, 0);
    v_buy_qty := COALESCE(v_offer.buy_qty, 0);
    v_get_qty := COALESCE(v_offer.get_qty, 0);

    FOR v_line IN SELECT line FROM jsonb_array_elements(v_prepared_lines) AS lines(line)
    LOOP
      v_target_matches := v_target_type IN ('', 'all')
        OR (v_target_type IN ('product', 'products', 'item')
            AND v_line->>'product_id' = v_target_id)
        OR (v_target_type IN ('category', 'categories')
            AND v_line->>'category_id' = v_target_id)
        OR (v_target_type IN ('subcategory', 'subcategories')
            AND v_line->>'subcategory_id' = v_target_id);
      IF v_target_matches THEN
        v_eligible_total := v_eligible_total + (v_line->>'gross')::NUMERIC;
      END IF;
    END LOOP;
    IF v_eligible_total <= 0 THEN
      CONTINUE;
    END IF;

    IF v_offer_type = 'bogo' THEN
      IF v_buy_qty <= 0 OR v_get_qty <= 0
         OR v_buy_qty <> TRUNC(v_buy_qty) OR v_get_qty <> TRUNC(v_get_qty) THEN
        CONTINUE;
      END IF;
      FOR v_line IN SELECT line FROM jsonb_array_elements(v_prepared_lines) AS lines(line)
      LOOP
        v_target_matches := v_target_type IN ('', 'all')
          OR (v_target_type IN ('product', 'products', 'item')
              AND v_line->>'product_id' = v_target_id)
          OR (v_target_type IN ('category', 'categories')
              AND v_line->>'category_id' = v_target_id)
          OR (v_target_type IN ('subcategory', 'subcategories')
              AND v_line->>'subcategory_id' = v_target_id);
        IF v_target_matches THEN
          v_line_discount := FLOOR(
            (v_line->>'quantity')::NUMERIC / (v_buy_qty + v_get_qty)
          ) * v_get_qty * (v_line->>'rate')::NUMERIC;
          IF v_line_discount > 0 THEN
            v_candidate_items := jsonb_set(
              v_candidate_items,
              ARRAY[v_line->>'product_id'],
              to_jsonb(ROUND(LEAST((v_line->>'gross')::NUMERIC, v_line_discount), 2)),
              TRUE
            );
            v_candidate_discount := v_candidate_discount + v_line_discount;
          END IF;
        END IF;
      END LOOP;
    ELSIF v_offer_type IN ('percentage', 'percent', 'percentage_discount') THEN
      IF v_discount_value <= 0 OR v_discount_value > 100 THEN
        CONTINUE;
      END IF;
      v_candidate_discount := v_eligible_total * v_discount_value / 100;
    ELSIF v_offer_type IN ('discount', 'fixed', 'flat', 'amount') THEN
      IF v_discount_value <= 0 THEN
        CONTINUE;
      END IF;
      v_candidate_discount := v_discount_value;
    ELSE
      CONTINUE;
    END IF;

    v_candidate_discount := ROUND(LEAST(v_eligible_total, v_candidate_discount), 2);
    IF v_offer_type <> 'bogo' THEN
      v_candidate_items := '{}'::JSONB;
      v_allocated_so_far := 0;
      v_line_index := 0;
      SELECT COUNT(*)
        INTO v_line_count
        FROM jsonb_array_elements(v_prepared_lines) AS lines(line)
       WHERE (v_target_type IN ('', 'all')
          OR (v_target_type IN ('product', 'products', 'item')
              AND line->>'product_id' = v_target_id)
          OR (v_target_type IN ('category', 'categories')
              AND line->>'category_id' = v_target_id)
          OR (v_target_type IN ('subcategory', 'subcategories')
              AND line->>'subcategory_id' = v_target_id));
      FOR v_line IN SELECT line FROM jsonb_array_elements(v_prepared_lines) AS lines(line)
      LOOP
        v_target_matches := v_target_type IN ('', 'all')
          OR (v_target_type IN ('product', 'products', 'item')
              AND v_line->>'product_id' = v_target_id)
          OR (v_target_type IN ('category', 'categories')
              AND v_line->>'category_id' = v_target_id)
          OR (v_target_type IN ('subcategory', 'subcategories')
              AND v_line->>'subcategory_id' = v_target_id);
        IF v_target_matches THEN
          v_line_index := v_line_index + 1;
          IF v_line_index = v_line_count THEN
            v_allocated_discount := ROUND(v_candidate_discount - v_allocated_so_far, 2);
          ELSE
            v_allocated_discount := ROUND(
              v_candidate_discount * (v_line->>'gross')::NUMERIC / v_eligible_total,
              2
            );
          END IF;
          v_allocated_discount := LEAST(
            (v_line->>'gross')::NUMERIC,
            GREATEST(0, v_allocated_discount)
          );
          v_allocated_so_far := v_allocated_so_far + v_allocated_discount;
          v_candidate_items := jsonb_set(
            v_candidate_items,
            ARRAY[v_line->>'product_id'],
            to_jsonb(v_allocated_discount),
            TRUE
          );
        END IF;
      END LOOP;
    END IF;

    IF v_candidate_discount > 0 THEN
      v_candidates := v_candidates || jsonb_build_array(jsonb_build_object(
        'kind', 'offer',
        'id', v_offer.id::TEXT,
        'discount_amount', CASE
          WHEN v_offer_type = 'bogo' THEN ROUND(v_candidate_discount, 2)
          ELSE v_allocated_so_far
        END,
        'item_discounts', v_candidate_items
      ));
    END IF;
  END LOOP;

  SELECT candidate
    INTO v_best_promotion
    FROM jsonb_array_elements(v_candidates) AS candidates(candidate)
   ORDER BY (candidate->>'discount_amount')::NUMERIC DESC,
            candidate->>'kind',
            candidate->>'id'
   LIMIT 1;

  IF v_best_promotion IS NULL THEN
    IF v_promotion IS NOT NULL AND v_promotion <> 'null'::JSONB THEN
      RAISE EXCEPTION 'POS_PROMOTION_MISMATCH';
    END IF;
    IF v_coupon_code <> '' THEN
      RAISE EXCEPTION 'POS_COUPON_NOT_ELIGIBLE';
    END IF;
  ELSE
    IF v_promotion IS NULL OR v_promotion = 'null'::JSONB
       OR v_promotion->>'kind' IS DISTINCT FROM v_best_promotion->>'kind'
       OR v_promotion->>'id' IS DISTINCT FROM v_best_promotion->>'id'
       OR ABS(
         COALESCE(NULLIF(v_promotion->>'discount_amount', '')::NUMERIC, 0)
         - (v_best_promotion->>'discount_amount')::NUMERIC
       ) > 0.01 THEN
      RAISE EXCEPTION 'POS_PROMOTION_MISMATCH';
    END IF;
    v_promotion_discount := (v_best_promotion->>'discount_amount')::NUMERIC;
  END IF;

  v_discount_override_id := NULLIF(v_header->>'manual_discount_approval_id', '')::UUID;
  IF v_manual_discount > 0 THEN
    IF (v_manual_type IN ('percentage', 'percent') AND v_manual_value > 20)
       OR (v_manual_type IN ('flat', 'fixed') AND v_manual_value > 500) THEN
      IF v_discount_override_id IS NULL OR NOT EXISTS (
        SELECT 1
          FROM nm_settlement.pos_override_approvals AS approval
         WHERE approval.id = v_discount_override_id
           AND approval.auth_user_id = auth.uid()
           AND approval.tenant_id = v_tenant_id
           AND approval.company_code = v_company_code
           AND approval.action_type = CASE
             WHEN v_manual_type IN ('percentage', 'percent') THEN 'high_discount_pct'
             ELSE 'high_discount_flat'
           END
           AND ABS(approval.original_value - v_subtotal) <= 0.01
           AND ABS(approval.requested_value - v_manual_value) <= 0.01
           AND approval.status = 'approved'
           AND approval.expires_at > NOW()
      ) THEN
        RAISE EXCEPTION 'POS_DISCOUNT_OVERRIDE_APPROVAL_REQUIRED';
      END IF;
      v_approval_ids := array_append(v_approval_ids, v_discount_override_id);
    ELSIF v_discount_override_id IS NOT NULL THEN
      RAISE EXCEPTION 'POS_UNNECESSARY_DISCOUNT_OVERRIDE';
    END IF;
  ELSIF v_discount_override_id IS NOT NULL THEN
    RAISE EXCEPTION 'POS_UNNECESSARY_DISCOUNT_OVERRIDE';
  END IF;

  v_global_discount := v_manual_discount + v_points_discount;
  IF v_global_discount + v_promotion_discount > v_subtotal + 0.01 THEN
    RAISE EXCEPTION 'POS_DISCOUNT_EXCEEDS_SUBTOTAL';
  END IF;
  v_total_discount := v_global_discount + v_promotion_discount;
  IF ABS(
    COALESCE(NULLIF(v_header->>'discount', '')::NUMERIC, 0)
    - v_total_discount
  ) > 0.01 THEN
    RAISE EXCEPTION 'POS_DISCOUNT_MISMATCH';
  END IF;
  v_raw_total := v_subtotal - v_total_discount + v_delivery_charge;
  IF v_raw_total < 0 THEN
    RAISE EXCEPTION 'INVALID_POS_TOTAL';
  END IF;
  v_expected_total := ROUND(v_raw_total);
  v_expected_round_off := ROUND(v_expected_total - v_raw_total, 2);
  v_client_total := NULLIF(v_header->>'total_amount', '')::NUMERIC;
  v_client_round_off := COALESCE(NULLIF(v_header->>'round_off', '')::NUMERIC, 0);
  v_client_total_gst := NULLIF(v_header->>'total_gst', '')::NUMERIC;

  IF v_client_total IS NULL OR ABS(v_client_total - v_expected_total) > 0.01
     OR ABS(v_client_round_off - v_expected_round_off) > 0.01 THEN
    RAISE EXCEPTION 'POS_TOTAL_MISMATCH';
  END IF;

  v_payment_amount := NULLIF(p_payload->'payment'->>'amount', '')::NUMERIC;
  IF v_payment_amount IS NULL OR v_payment_amount < v_expected_total THEN
    RAISE EXCEPTION 'INSUFFICIENT_PAYMENT';
  END IF;

  v_remaining_gross := v_subtotal - v_promotion_discount;
  v_allocated_so_far := 0;
  v_line_index := 0;
  SELECT COUNT(*) INTO v_line_count FROM jsonb_array_elements(v_prepared_lines);

  FOR v_line IN SELECT line FROM jsonb_array_elements(v_prepared_lines) AS lines(line)
  LOOP
    v_product_id := (v_line->>'product_id')::BIGINT;
    v_line_discount := COALESCE(
      NULLIF(v_best_promotion->'item_discounts'->>(v_product_id::TEXT), '')::NUMERIC,
      0
    );
    v_after_promotion := (v_line->>'gross')::NUMERIC - v_line_discount;
    IF v_remaining_gross > 0 THEN
      v_allocated_discount := ROUND(
        v_global_discount * v_after_promotion / v_remaining_gross,
        2
      );
    ELSE
      v_allocated_discount := 0;
    END IF;
    v_allocated_discount := LEAST(v_after_promotion, GREATEST(0, v_allocated_discount));
    v_line_discount := ROUND(v_line_discount + v_allocated_discount, 2);
    v_net_amount := ROUND(GREATEST(0, v_after_promotion - v_allocated_discount), 2);
    v_taxable_amount := v_net_amount / (1 + (v_line->>'gst_percent')::NUMERIC / 100);
    v_line_gst := ROUND(v_net_amount - v_taxable_amount, 2);
    v_total_gst := v_total_gst + v_line_gst;
    v_line_index := v_line_index + 1;

    v_prepared_lines := jsonb_set(
      v_prepared_lines,
      ARRAY[(v_line_index - 1)::TEXT],
      v_line || jsonb_build_object(
        'discount_amount', v_line_discount,
        'gst_amount', v_line_gst,
        'total', v_net_amount
      ),
      FALSE
    );
  END LOOP;

  v_total_gst := ROUND(v_total_gst, 2);
  IF v_client_total_gst IS NULL OR ABS(v_client_total_gst - v_total_gst) > 0.01 THEN
    RAISE EXCEPTION 'POS_GST_TOTAL_MISMATCH';
  END IF;

  INSERT INTO public.orders (
    order_number,
    order_type,
    user_id,
    customer_name,
    user_mobile,
    customer_phone,
    delivery_address,
    subtotal,
    discount,
    delivery_charge,
    total_amount,
    total_gst,
    gst_pricing_mode,
    round_off,
    coupon_id,
    coupon_discount,
    offer_id,
    offer_discount,
    manual_discount_type,
    manual_discount_value,
    points_discount,
    cashier_admin_user_id,
    tenant_id,
    company_code,
    payment_method,
    payment_status,
    order_status,
    created_at,
    updated_at,
    status
  )
  VALUES (
    'POS-' || gen_random_uuid()::TEXT,
    COALESCE(NULLIF(v_header->>'order_type', ''), 'pos_counter'),
    v_customer_id,
    COALESCE(NULLIF(v_header->>'customer_name', ''), 'Walk-in Customer'),
    NULLIF(v_header->>'user_mobile', ''),
    NULLIF(v_header->>'user_mobile', ''),
    NULLIF(v_header->>'delivery_address', ''),
    ROUND(v_subtotal, 2),
    ROUND(v_total_discount, 2),
    ROUND(v_delivery_charge, 2),
    v_expected_total,
    v_total_gst,
    v_gst_mode,
    v_expected_round_off,
    CASE WHEN v_best_promotion->>'kind' = 'coupon'
      THEN (v_best_promotion->>'id')::BIGINT ELSE NULL END,
    CASE WHEN v_best_promotion->>'kind' = 'coupon'
      THEN v_promotion_discount ELSE 0 END,
    CASE WHEN v_best_promotion->>'kind' = 'offer'
      THEN (v_best_promotion->>'id')::BIGINT ELSE NULL END,
    CASE WHEN v_best_promotion->>'kind' = 'offer'
      THEN v_promotion_discount ELSE 0 END,
    NULLIF(v_manual_type, ''),
    ROUND(v_manual_value, 2),
    ROUND(v_points_discount, 2),
    v_admin.id,
    v_tenant_id,
    v_company_code,
    v_payment_method,
    'paid',
    COALESCE(NULLIF(v_header->>'order_status', ''), 'delivered'),
    NOW(),
    NOW(),
    COALESCE(NULLIF(v_header->>'order_status', ''), 'delivered')
  )
  RETURNING id INTO v_order_id;

  INSERT INTO public.order_items (
    order_id,
    tenant_id,
    company_code,
    product_id,
    product_name,
    quantity,
    qty,
    rate,
    price,
    discount_amount,
    gst_percent,
    gst_amount,
    hsn_code_snapshot,
    total
  )
  SELECT
    v_order_id,
    v_tenant_id,
    v_company_code,
    (line->>'product_id')::BIGINT,
    line->>'product_name',
    (line->>'quantity')::NUMERIC,
    (line->>'quantity')::NUMERIC,
    (line->>'rate')::NUMERIC,
    (line->>'rate')::NUMERIC,
    (line->>'discount_amount')::NUMERIC,
    (line->>'gst_percent')::NUMERIC,
    (line->>'gst_amount')::NUMERIC,
    line->>'hsn_code',
    (line->>'total')::NUMERIC
  FROM jsonb_array_elements(v_prepared_lines) AS lines(line);

  FOR v_line IN SELECT line FROM jsonb_array_elements(v_prepared_lines) AS lines(line)
  LOOP
    v_product_id:=(v_line->>'product_id')::bigint;
    v_quantity:=(v_line->>'quantity')::numeric;
    UPDATE public.products
       SET stock=stock-v_quantity,updated_at=NOW()
     WHERE id=v_product_id AND tenant_id=v_tenant_id AND company_code=v_company_code
       AND stock>=v_quantity AND is_active AND COALESCE(is_deleted,false)=false
     RETURNING stock INTO v_updated_stock;
    IF NOT FOUND THEN RAISE EXCEPTION 'INSUFFICIENT_STOCK'; END IF;
    INSERT INTO public.inventory_logs (tenant_id,company_code,product_id,old_stock,new_stock,
      change_qty,change_type,reference_id,admin_user_id,narration)
    VALUES(v_tenant_id,v_company_code,v_product_id,v_updated_stock+v_quantity,v_updated_stock,
      -v_quantity,'sale',v_order_id,v_admin.id,'POS checkout');
  END LOOP;

  INSERT INTO public.payment_transactions (tenant_id,company_code,order_id,transaction_id,method,amount,status,admin_user_id)
  VALUES (v_tenant_id,v_company_code,v_order_id,p_payload->>'transaction_id',v_payment_method,v_payment_amount,'success',v_admin.id);

  IF v_best_promotion->>'kind' = 'coupon' THEN
    UPDATE public.coupons
       SET used_count = COALESCE(used_count, 0) + 1,
           updated_at = NOW()
     WHERE id = (v_best_promotion->>'id')::BIGINT
       AND tenant_id = v_tenant_id
       AND company_code = v_company_code;
  END IF;

  IF cardinality(v_approval_ids) > 0 THEN
    UPDATE nm_settlement.pos_override_approvals AS approval
       SET status = 'consumed',
           order_id = v_order_id,
           consumed_at = NOW()
     WHERE approval.id = ANY(v_approval_ids)
       AND approval.auth_user_id = auth.uid()
       AND approval.tenant_id = v_tenant_id
       AND approval.company_code = v_company_code
       AND approval.status = 'approved'
       AND approval.expires_at > NOW();

    IF NOT FOUND OR (
      SELECT COUNT(*)
        FROM nm_settlement.pos_override_approvals AS approval
       WHERE approval.id = ANY(v_approval_ids)
         AND approval.order_id = v_order_id
    ) <> cardinality(v_approval_ids) THEN
      RAISE EXCEPTION 'POS_OVERRIDE_APPROVAL_ALREADY_USED';
    END IF;
  END IF;

  RETURN v_order_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.authorize_pos_override_v2(p_action_type text, p_product_id bigint, p_original_value numeric, p_requested_value numeric, p_tenant_id bigint, p_company_code text, p_reason text, p_remarks text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_admin public.admin_users%ROWTYPE;
  v_product public.products%ROWTYPE;
  v_original_price NUMERIC;
  v_approval_id UUID;
BEGIN
  IF auth.uid() IS NULL OR p_tenant_id IS NULL OR NULLIF(BTRIM(p_company_code), '') IS NULL THEN
    RAISE EXCEPTION 'POS_MANAGER_AUTHORIZATION_REQUIRED';
  END IF;

  SELECT *
    INTO v_admin
    FROM public.admin_users AS admin_user
   WHERE admin_user.auth_user_id = auth.uid()
     AND admin_user.tenant_id = p_tenant_id
     AND admin_user.company_code = p_company_code
     AND admin_user.is_active IS TRUE
     AND LOWER(COALESCE(admin_user.status, '')) = 'active'
     AND LOWER(COALESCE(admin_user.role, '')) IN ('admin', 'manager')
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'POS_MANAGER_AUTHORIZATION_REQUIRED';
  END IF;

  IF NULLIF(BTRIM(p_reason), '') IS NULL THEN
    RAISE EXCEPTION 'POS_OVERRIDE_REASON_REQUIRED';
  END IF;

  IF p_action_type = 'price_override' THEN
    IF p_product_id IS NULL OR p_original_value IS NULL OR p_requested_value IS NULL
       OR p_requested_value < 0
       OR p_original_value::TEXT IN ('NaN', 'Infinity', '-Infinity')
       OR p_requested_value::TEXT IN ('NaN', 'Infinity', '-Infinity') THEN
      RAISE EXCEPTION 'INVALID_POS_PRICE_OVERRIDE';
    END IF;

    SELECT *
      INTO v_product
      FROM public.products AS product
     WHERE product.id = p_product_id
       AND product.tenant_id = p_tenant_id
       AND product.company_code = p_company_code
     FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'POS_PRODUCT_NOT_FOUND_IN_STORE';
    END IF;

    v_original_price := CASE
      WHEN v_product.onlinerate IS NOT NULL AND v_product.onlinerate <> 0
        THEN v_product.onlinerate
      WHEN v_product.sale_rate IS NOT NULL THEN v_product.sale_rate
      WHEN v_product.onlinerate = 0 THEN 0
      ELSE NULL
    END;

    IF v_original_price IS NULL
       OR ABS(v_original_price - p_original_value) > 0.01 THEN
      RAISE EXCEPTION 'POS_PRICE_CHANGED_RELOAD_PRODUCT';
    END IF;
  ELSIF p_action_type = 'high_discount_pct' THEN
    IF p_original_value IS NULL OR p_original_value < 0
       OR p_requested_value IS NULL OR p_requested_value <= 20
       OR p_requested_value > 100 THEN
      RAISE EXCEPTION 'INVALID_POS_DISCOUNT_OVERRIDE';
    END IF;
  ELSIF p_action_type = 'high_discount_flat' THEN
    IF p_original_value IS NULL OR p_original_value < 0
       OR p_requested_value IS NULL OR p_requested_value <= 500
       OR p_requested_value > p_original_value THEN
      RAISE EXCEPTION 'INVALID_POS_DISCOUNT_OVERRIDE';
    END IF;
  ELSIF p_action_type = 'void_sale' THEN
    IF p_product_id IS NOT NULL THEN
      RAISE EXCEPTION 'INVALID_POS_VOID_OVERRIDE';
    END IF;
  ELSE
    RAISE EXCEPTION 'UNSUPPORTED_POS_OVERRIDE_ACTION';
  END IF;

  INSERT INTO nm_settlement.pos_override_approvals (
    auth_user_id,
    admin_user_id,
    tenant_id,
    company_code,
    action_type,
    product_id,
    original_value,
    requested_value,
    reason,
    remarks,
    status,
    consumed_at
  )
  VALUES (
    auth.uid(),
    v_admin.id,
    p_tenant_id,
    p_company_code,
    p_action_type,
    p_product_id,
    p_original_value,
    p_requested_value,
    LEFT(BTRIM(p_reason), 200),
    NULLIF(LEFT(BTRIM(COALESCE(p_remarks, '')), 500), ''),
    CASE WHEN p_action_type = 'void_sale' THEN 'consumed' ELSE 'approved' END,
    CASE WHEN p_action_type = 'void_sale' THEN NOW() ELSE NULL END
  )
  RETURNING id INTO v_approval_id;

  RETURN v_approval_id;
END;
$function$;

REVOKE ALL ON FUNCTION nm_settlement.place_pos_order_v2(jsonb) FROM public,anon,authenticated;
REVOKE ALL ON FUNCTION public.authorize_pos_override_v2(text,bigint,numeric,numeric,bigint,text,text,text) FROM public,anon;
GRANT EXECUTE ON FUNCTION public.authorize_pos_override_v2(text,bigint,numeric,numeric,bigint,text,text,text) TO authenticated;

CREATE OR REPLACE FUNCTION nm_settlement.cashier(p_tenant bigint,p_company text)
RETURNS bigint LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE a bigint;
BEGIN
 SELECT au.id INTO STRICT a FROM public.admin_users au JOIN public.companies co ON co.id=au.tenant_id
  WHERE au.auth_user_id=auth.uid() AND au.tenant_id=p_tenant AND au.company_code=p_company AND co.company_code=p_company
  AND au.is_active IS TRUE AND lower(au.status)='active' AND co.is_active IS TRUE AND lower(co.status)='active'
  AND lower(au.role) IN ('super_admin','admin','manager','cashier');
 RETURN a;
EXCEPTION WHEN NO_DATA_FOUND OR TOO_MANY_ROWS THEN
 RAISE EXCEPTION 'POS_RETRY_NOT_AUTHORIZED' USING errcode='42501';
END $$;
REVOKE ALL ON FUNCTION nm_settlement.cashier(bigint,text) FROM public,anon,authenticated;
CREATE OR REPLACE FUNCTION nm_settlement.key_ok(k text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT coalesce(k ~ '^tx2_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$',false)
$$;
REVOKE ALL ON FUNCTION nm_settlement.key_ok(text) FROM public,anon,authenticated;

CREATE OR REPLACE FUNCTION public.pos_checkout_once(p_payload jsonb)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
 h jsonb:=p_payload->'order_header'; p jsonb:=p_payload->'payment';
 t bigint:=nullif(h->>'tenant_id','')::bigint; c text:=h->>'company_code';
 a bigint:=nm_settlement.cashier(t,c); k text:=p_payload->>'transaction_id'; u uuid:=auth.uid();
 d bytea:=pg_catalog.sha256(pg_catalog.convert_to(p_payload::text,'UTF8'));
 r nm_settlement.receipts; sid bigint; saved bigint;
 x numeric; y numeric; z numeric; gross numeric; change_due numeric; due numeric;
BEGIN
 IF a IS DISTINCT FROM NULLIF(h->>'cashier_admin_user_id','')::bigint THEN
   RAISE EXCEPTION 'POS_RETRY_NOT_AUTHORIZED' USING errcode='42501';
 END IF;
 IF NOT nm_settlement.key_ok(k) OR h->>'order_type' IS DISTINCT FROM 'pos_counter'
  THEN RAISE EXCEPTION 'POS_RETRY_INVALID_KEY'; END IF;
 x:=(p#>>'{tenders,cash}')::numeric; y:=(p#>>'{tenders,upi}')::numeric; z:=(p#>>'{tenders,card}')::numeric;
 gross:=(p->>'received')::numeric; change_due:=(p->>'change')::numeric; due:=(h->>'total_amount')::numeric;
 IF NOT coalesce(x>=0 AND y>=0 AND z>=0 AND gross>=0 AND gross<1e14 AND change_due>=0
  AND x=round(x,2) AND y=round(y,2) AND z=round(z,2) AND gross=round(gross,2)
  AND x+y+z=due AND gross-change_due=due AND (p->>'amount')::numeric=due
  AND p->>'method'=h->>'payment_method' AND p->>'method'=CASE WHEN (x>0)::int+(y>0)::int+(z>0)::int>1 THEN 'mixed'
    WHEN y>0 THEN 'upi' WHEN z>0 THEN 'card' ELSE 'cash' END,false)
  THEN RAISE EXCEPTION 'POS_RETRY_INVALID_SETTLEMENT'; END IF;
 INSERT INTO nm_settlement.receipts(tenant,company,request_id,actor,request_digest,cash,upi,card,cashier_admin_user_id)
 VALUES(t::text,c,k,u,d,x,y,z,a) ON CONFLICT(tenant,company,request_id) DO NOTHING;
 IF NOT FOUND THEN
  SELECT * INTO r FROM nm_settlement.receipts WHERE tenant=t::text AND company=c AND request_id=k;
  IF r.actor IS DISTINCT FROM u OR r.cashier_admin_user_id IS DISTINCT FROM a THEN RAISE EXCEPTION 'POS_RETRY_REQUEST_MISMATCH'; END IF;
  IF r.abandoned THEN RAISE EXCEPTION 'POS_RETRY_ABANDONED'; END IF;
  IF r.request_digest IS DISTINCT FROM d OR r.order_id IS NULL THEN RAISE EXCEPTION 'POS_RETRY_REQUEST_MISMATCH'; END IF;
  RETURN r.order_id;
 END IF;
 SELECT s.id INTO STRICT sid FROM public.pos_cashier_shifts s
 WHERE s.tenant_id=t AND s.company_code=c AND s.admin_user_id=a AND s.status='open' FOR UPDATE;
 saved:=nm_settlement.place_pos_order_v2(p_payload);
 UPDATE public.orders o SET cashier_shift_id=sid,transaction_id=k
  WHERE o.id=saved AND o.tenant_id=t AND o.company_code=c AND o.cashier_admin_user_id=a
  AND o.order_type='pos_counter' AND o.payment_status='paid' AND o.total_amount=due
  AND (o.cashier_shift_id IS NULL OR o.cashier_shift_id=sid) AND (o.transaction_id IS NULL OR o.transaction_id=k);
 IF NOT FOUND THEN RAISE EXCEPTION 'POS_RETRY_ORDER_MISMATCH'; END IF;
 UPDATE nm_settlement.receipts SET order_id=saved WHERE tenant=t::text AND company=c AND request_id=k;
 RETURN saved;
END $$;

CREATE OR REPLACE FUNCTION public.pos_checkout_status(p_tenant_id bigint,p_company_code text,p_request_id text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE a bigint:=nm_settlement.cashier(p_tenant_id,p_company_code); r nm_settlement.receipts;
BEGIN
 SELECT * INTO r FROM nm_settlement.receipts WHERE tenant=p_tenant_id::text AND company=p_company_code
  AND request_id=p_request_id AND actor=auth.uid() AND cashier_admin_user_id=a;
 IF r.abandoned THEN RETURN jsonb_build_object('status','abandoned'); END IF;
 RETURN CASE WHEN r.order_id IS NULL THEN jsonb_build_object('status','unknown')
      ELSE jsonb_build_object('status','saved','order_id',r.order_id::text) END;
END $$;

-- Use only after cashier verifies any external tender movement independently.
-- Conflict on the same primary key serializes against an in-flight checkout.
CREATE OR REPLACE FUNCTION public.pos_checkout_abandon(p_tenant_id bigint,p_company_code text,p_request_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a bigint:=nm_settlement.cashier(p_tenant_id,p_company_code); u uuid:=auth.uid(); r nm_settlement.receipts;
BEGIN
 IF NOT nm_settlement.key_ok(p_request_id) THEN RAISE EXCEPTION 'POS_RETRY_INVALID_KEY'; END IF;
 INSERT INTO nm_settlement.receipts(tenant,company,request_id,actor,request_digest,cash,upi,card,cashier_admin_user_id,abandoned)
 VALUES(p_tenant_id::text,p_company_code,p_request_id,u,'\x'::bytea,0,0,0,a,true)
 ON CONFLICT(tenant,company,request_id) DO NOTHING;
 SELECT * INTO r FROM nm_settlement.receipts WHERE tenant=p_tenant_id::text AND company=p_company_code AND request_id=p_request_id;
 IF r.actor IS DISTINCT FROM u OR r.cashier_admin_user_id IS DISTINCT FROM a THEN RAISE EXCEPTION 'POS_RETRY_REQUEST_MISMATCH'; END IF;
 IF r.order_id IS NOT NULL THEN RETURN jsonb_build_object('status','saved','order_id',r.order_id::text); END IF;
 IF r.abandoned THEN RETURN jsonb_build_object('status','abandoned'); END IF;
 RETURN jsonb_build_object('status','unknown');
END $$;
REVOKE ALL ON FUNCTION public.pos_checkout_once(jsonb),public.pos_checkout_status(bigint,text,text),public.pos_checkout_abandon(bigint,text,text) FROM public,anon;
GRANT EXECUTE ON FUNCTION public.pos_checkout_once(jsonb),public.pos_checkout_status(bigint,text,text),public.pos_checkout_abandon(bigint,text,text) TO authenticated;

-- Component: shift-staging.sql
-- Reviewed staging only. Only count the cash share of a known, balanced split.

set local search_path = pg_catalog;
do $upgrade$
declare
  fn record;
  ddl text;
  guard text := 'AND LOWER(COALESCE(order_row.payment_method, '''')) IN (''mixed'', ''split'')';
  cash_only text := 'AND LOWER(COALESCE(order_row.payment_method, '''')) = ''cash''';
  subtotal text := 'SUM(order_row.total_amount)';
  seen integer := 0;
begin
  for fn in select p.oid,p.proowner,p.prosecdef,pg_get_functiondef(p.oid) as definition
    from pg_proc p where p.pronamespace='public'::regnamespace and p.proname in
    ('pos_cashier_shift_close','pos_cashier_shift_record_movement')
  loop
    if pg_get_userbyid(fn.proowner)<>current_user or not fn.prosecdef then raise exception 'Review owner'; end if;
    ddl := fn.definition;
    if strpos(ddl,guard)=0 or strpos(ddl,cash_only)=0 or strpos(ddl,subtotal)=0
      or strpos(ddl,'p_tenant_id bigint')=0 then raise exception 'Review shift function before upgrading'; end if;
    ddl := replace(ddl,guard,guard || $check$
      AND NOT EXISTS (
        SELECT 1 FROM nm_settlement.receipts r WHERE r.order_id=order_row.id
          AND r.tenant=v_shift.tenant_id::text AND r.company=v_shift.company_code
          AND r.cash+r.upi+r.card=order_row.total_amount
      )$check$);
    ddl := replace(ddl,cash_only,$filter$AND lower(order_row.payment_method) IN ('cash','mixed','split')$filter$);
    ddl := replace(ddl,subtotal,$sum$SUM(case when lower(order_row.payment_method)='cash'
      then order_row.total_amount else (select r.cash from nm_settlement.receipts r
        where r.order_id=order_row.id and r.tenant=v_shift.tenant_id::text
        and r.company=v_shift.company_code) end)$sum$);
    execute ddl;
    seen := seen+1;
  end loop;
  if seen<>2 then raise exception 'Expected two shift functions'; end if;
end $upgrade$;
COMMIT;

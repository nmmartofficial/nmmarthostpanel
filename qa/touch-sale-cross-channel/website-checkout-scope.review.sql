-- Review-only candidate based on website 0c847f7; never run this file on production.
-- Website-only version preserving the existing atomic order checks and legacy RPC.
BEGIN;
CREATE OR REPLACE FUNCTION public.place_website_order_confirmed(p_customer_id text, p_customer_name text, p_customer_phone text, p_shipping_address text, p_landmark text, p_pincode text, p_payment_method text, p_idempotency_key text, p_items jsonb, p_delivery_distance_meters bigint, p_expected_total_paise bigint)
 RETURNS TABLE(id text, total numeric, subtotal numeric, status text, payment_status text, delivery_charge numeric, delivery_distance_meters bigint)
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'extensions', 'auth'
AS $function$
DECLARE
  v_customer_uuid uuid;
  v_order_id bigint;
  v_item jsonb;
  v_quantity integer;
  v_product_id bigint;
  v_product record;
  v_unit_price numeric;
  v_line_total numeric;
  v_subtotal numeric := 0;
  v_total numeric := 0;
  v_delivery_charge numeric := 0;
  v_order_items jsonb := '[]'::jsonb;
  v_request_items jsonb := '[]'::jsonb;
  v_request_payload jsonb;
  v_request_hash text;
  v_existing_hash text;
  v_previous_stock numeric;
  v_new_stock numeric;
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'Secure website checkout requires the server role';
  END IF;

  IF p_customer_id IS NULL OR btrim(p_customer_id) = '' THEN
    RAISE EXCEPTION 'customer_id is required';
  END IF;
  v_customer_uuid := p_customer_id::uuid;

  IF p_shipping_address IS NULL OR btrim(p_shipping_address) = '' THEN
    RAISE EXCEPTION 'shipping_address is required';
  END IF;
  IF p_pincode IS NULL OR p_pincode !~ '^[0-9]{6}$' THEN
    RAISE EXCEPTION 'A valid pincode is required';
  END IF;
  IF p_payment_method NOT IN ('cod', 'upi', 'card_at_home') THEN
    RAISE EXCEPTION 'Invalid payment method';
  END IF;
  IF p_idempotency_key IS NULL OR btrim(p_idempotency_key) = '' THEN
    RAISE EXCEPTION 'idempotency_key is required';
  END IF;
  IF p_delivery_distance_meters IS NULL OR p_delivery_distance_meters < 0 OR p_delivery_distance_meters > 8000 THEN RAISE EXCEPTION 'Delivery distance must be between 0 and 8000 meters'; END IF;
  IF p_expected_total_paise IS NULL OR p_expected_total_paise <= 0 THEN
    RAISE EXCEPTION USING ERRCODE = 'NM001', MESSAGE = 'A confirmed order total is required';
  END IF;
  IF p_customer_phone IS NULL OR p_customer_phone !~ '^[6-9][0-9]{9}$' THEN
    RAISE EXCEPTION USING ERRCODE = 'NM002', MESSAGE = 'A valid delivery phone number is required';
  END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
    RAISE EXCEPTION 'items must be a JSON array';
  END IF;
  IF jsonb_array_length(p_items) = 0 OR jsonb_array_length(p_items) > 100 THEN
    RAISE EXCEPTION 'Cart item count is invalid';
  END IF;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items) AS items(value)
  LOOP
    IF jsonb_typeof(v_item) <> 'object' THEN
      RAISE EXCEPTION 'Each item must be an object';
    END IF;

    v_product_id := NULLIF(v_item ->> 'product_id', '')::bigint;
    v_quantity := NULLIF(v_item ->> 'quantity', '')::integer;
    IF v_product_id IS NULL OR v_product_id <= 0 THEN
      RAISE EXCEPTION 'Invalid product_id supplied';
    END IF;
    IF v_quantity IS NULL OR v_quantity <= 0 THEN
      RAISE EXCEPTION 'Quantity must be a positive integer';
    END IF;
    IF v_quantity <> (v_item ->> 'quantity')::numeric::integer THEN
      RAISE EXCEPTION 'Quantity must be a whole number';
    END IF;
    IF EXISTS (
      SELECT 1
      FROM jsonb_array_elements(v_request_items) AS requested(value)
      WHERE (requested.value ->> 'product_id')::bigint = v_product_id
    ) THEN
      RAISE EXCEPTION 'Duplicate product IDs are not allowed in checkout';
    END IF;

    v_request_items := v_request_items || jsonb_build_array(
      jsonb_build_object('product_id', v_product_id, 'quantity', v_quantity)
    );
  END LOOP;

  v_request_payload := jsonb_build_object(
    'customer_id', v_customer_uuid,
    'customer_name', COALESCE(btrim(p_customer_name), ''),
    'customer_phone', COALESCE(btrim(p_customer_phone), ''),
    'shipping_address', btrim(p_shipping_address),
    'landmark', COALESCE(btrim(p_landmark), ''),
    'pincode', p_pincode,
    'payment_method', p_payment_method,
    'items', v_request_items
  );
  v_request_hash := encode(
    extensions.digest(convert_to(v_request_payload::text, 'UTF8'), 'sha256'),
    'hex'
  );

  PERFORM pg_advisory_xact_lock(
    hashtextextended(v_customer_uuid::text || ':' || p_idempotency_key, 0)
  );

  SELECT o.id, o.idempotency_payload_hash
  INTO v_order_id, v_existing_hash
  FROM public.orders AS o
  WHERE o.customer_id = v_customer_uuid
    AND o.tenant_id = 1 AND o.company_code = 'NMM001'
    AND o.idempotency_key = p_idempotency_key
  LIMIT 1
  FOR UPDATE;

  IF v_order_id IS NOT NULL THEN
    IF v_existing_hash IS NULL OR v_existing_hash <> v_request_hash THEN
      RAISE EXCEPTION 'Idempotency key was already used for different order details';
    END IF;

    RETURN QUERY
    SELECT
      o.id::text,
      COALESCE(o.total, 0),
      COALESCE(o.subtotal, 0),
      COALESCE(o.status, 'pending')::text,
      COALESCE(o.payment_status, 'pending')::text,
      COALESCE(o.delivery_charge, 0),
      o.delivery_distance_meters
    FROM public.orders AS o
    WHERE o.id = v_order_id AND o.tenant_id = 1 AND o.company_code = 'NMM001';
    RETURN;
  END IF;

  FOR v_product_id IN
    SELECT (value ->> 'product_id')::bigint
    FROM jsonb_array_elements(v_request_items) AS items(value)
    ORDER BY 1
  LOOP
    PERFORM 1
    FROM public.products AS p
    WHERE p.id = v_product_id AND p.tenant_id = 1 AND p.company_code = 'NMM001'
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Product not found: %', v_product_id;
    END IF;
  END LOOP;

  FOR v_item IN SELECT value FROM jsonb_array_elements(v_request_items) AS items(value)
  LOOP
    v_product_id := (v_item ->> 'product_id')::bigint;
    v_quantity := (v_item ->> 'quantity')::integer;

    SELECT p.* INTO v_product
    FROM public.products AS p
    WHERE p.id = v_product_id AND p.tenant_id = 1 AND p.company_code = 'NMM001';

    IF v_product.is_deleted = true THEN
      RAISE EXCEPTION 'Product is unavailable: %', v_product_id;
    END IF;
    IF v_product.is_active = false THEN
      RAISE EXCEPTION 'Product is inactive: %', v_product_id;
    END IF;

    v_previous_stock := COALESCE(v_product.stock, 0)::numeric;
    IF v_previous_stock < v_quantity THEN
      RAISE EXCEPTION 'Insufficient stock for product %', v_product_id;
    END IF;

    v_unit_price := CASE
      WHEN COALESCE(v_product.mrp, 0) > 0
        AND COALESCE(
          v_product.discount_percent,
          v_product.discount_pct,
          v_product.discperc,
          v_product.discount,
          0
        ) > 0
        AND COALESCE(
          v_product.discount_percent,
          v_product.discount_pct,
          v_product.discperc,
          v_product.discount,
          0
        ) < 100
        AND (COALESCE(v_product.sale_rate, 0) <= 0 OR v_product.sale_rate >= v_product.mrp)
      THEN GREATEST(
        0,
        ROUND(
          v_product.mrp * (
            1 - COALESCE(
              v_product.discount_percent,
              v_product.discount_pct,
              v_product.discperc,
              v_product.discount,
              0
            ) / 100.0
          )
        )
      )
      WHEN COALESCE(v_product.sale_rate, 0) > 0 THEN v_product.sale_rate
      ELSE COALESCE(v_product.mrp, 0)
    END;

    IF v_unit_price <= 0 THEN
      RAISE EXCEPTION 'Product price missing for product %', v_product_id;
    END IF;

    v_line_total := v_unit_price * v_quantity;
    v_subtotal := v_subtotal + v_line_total;
    v_order_items := v_order_items || jsonb_build_array(
      jsonb_build_object(
        'product_id', v_product_id,
        'quantity', v_quantity,
        'name', v_product.name,
        'image_url', COALESCE(v_product.image_url, v_product.picture, v_product.imagename),
        'unit_price', v_unit_price,
        'line_total', v_line_total
      )
    );
  END LOOP;

  IF v_subtotal >= 499 THEN v_delivery_charge := 0; ELSE v_delivery_charge := 20; END IF;

  v_total := v_subtotal + v_delivery_charge;

  -- Compare under the existing product locks before inserting or updating anything.
  IF round(v_total * 100) <> p_expected_total_paise THEN
    RAISE EXCEPTION USING ERRCODE = 'NM003', MESSAGE = 'Checkout total changed';
  END IF;

  INSERT INTO public.orders (
    customer_id,
    customer_name,
    customer_phone,
    shipping_address,
    delivery_address,
    landmark,
    pincode,
    tenant_id,
    company_code,
    order_number,
    subtotal,
    delivery_charge,
    delivery_distance_meters,
    total,
    total_amount,
    payment_method,
    payment_mode,
    payment_status,
    order_status,
    status,
    created_at,
    updated_at,
    idempotency_key,
    idempotency_payload_hash,
    items
  )
  VALUES (
    v_customer_uuid,
    p_customer_name,
    p_customer_phone,
    p_shipping_address,
    p_shipping_address,
    p_landmark,
    p_pincode,
    1,
    'NMM001',
    'NM' || lpad(nextval('public.website_order_number_seq')::text, 5, '0'),
    v_subtotal,
    v_delivery_charge,
    p_delivery_distance_meters,
    v_total,
    v_total,
    p_payment_method,
    p_payment_method,
    'pending',
    'pending',
    'pending',
    now(),
    now(),
    p_idempotency_key,
    v_request_hash,
    v_order_items
  )
  RETURNING public.orders.id INTO v_order_id;

  FOR v_item IN SELECT value FROM jsonb_array_elements(v_request_items) AS items(value)
  LOOP
    v_product_id := (v_item ->> 'product_id')::bigint;
    v_quantity := (v_item ->> 'quantity')::integer;
    UPDATE public.products AS p
    SET stock = p.stock - v_quantity,
        updated_at = now()
    WHERE p.id = v_product_id AND p.tenant_id = 1 AND p.company_code = 'NMM001';
  END LOOP;

  RETURN QUERY
  SELECT
    o.id::text,
    COALESCE(o.total, 0),
    COALESCE(o.subtotal, 0),
    COALESCE(o.status, 'pending')::text,
    COALESCE(o.payment_status, 'pending')::text,
    COALESCE(o.delivery_charge, 0),
    o.delivery_distance_meters
  FROM public.orders AS o
  WHERE o.id = v_order_id AND o.tenant_id = 1 AND o.company_code = 'NMM001';
END;
$function$
;
REVOKE ALL ON FUNCTION public.place_website_order_confirmed(text,text,text,text,text,text,text,text,jsonb,bigint,bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.place_website_order_confirmed(text,text,text,text,text,text,text,text,jsonb,bigint,bigint) TO service_role;
COMMIT;

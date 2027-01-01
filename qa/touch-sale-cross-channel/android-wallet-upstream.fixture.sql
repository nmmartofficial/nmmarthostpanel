BEGIN;

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS idempotency_key text,
  ADD COLUMN IF NOT EXISTS idempotency_payload_hash text,
  ADD COLUMN IF NOT EXISTS delivery_distance_meters bigint,
  ADD COLUMN IF NOT EXISTS wallet_applied numeric(14,2),
  ADD COLUMN IF NOT EXISTS amount_due numeric(14,2);

CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_customer_idempotency_key
  ON public.orders (customer_id, idempotency_key)
  WHERE customer_id IS NOT NULL
    AND idempotency_key IS NOT NULL;

CREATE OR REPLACE FUNCTION public.place_app_order_with_wallet(
  p_customer_id text,
  p_customer_name text,
  p_customer_phone text,
  p_shipping_address text,
  p_landmark text,
  p_pincode text,
  p_payment_method text,
  p_idempotency_key text,
  p_items jsonb,
  p_delivery_distance_meters bigint,
  p_wallet_amount numeric,
  p_customer_email text
)
RETURNS TABLE(
  id text,
  total numeric,
  subtotal numeric,
  status text,
  payment_status text,
  wallet_applied numeric,
  amount_due numeric,
  customer_id uuid
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, auth, extensions, pg_temp
AS $function$
DECLARE
  v_customer_uuid uuid;
  v_auth_email text;
  v_email_confirmed boolean;
  v_customer_email text;
  v_customer_user_id bigint;
  v_customer_user_count integer;
  v_user_tenant_id bigint;
  v_user_company_code text;
  v_tenant_id bigint;
  v_company_code text;
  v_wallet_id bigint;
  v_wallet_count integer;
  v_wallet_balance numeric;
  v_wallet_closing_balance numeric;
  v_wallet_applied numeric;
  v_amount_due numeric;
  v_subtotal numeric := 0;
  v_discount numeric := 0;
  v_delivery_charge numeric;
  v_total numeric;
  v_unit_price numeric;
  v_discount_percent numeric;
  v_gst_percent numeric;
  v_cess_percent numeric;
  v_line_total numeric;
  v_line_discount numeric;
  v_taxable_amount numeric;
  v_gst_amount numeric;
  v_cgst_amount numeric;
  v_sgst_amount numeric;
  v_cess_amount numeric;
  v_cgst_total numeric := 0;
  v_sgst_total numeric := 0;
  v_cess_total numeric := 0;
  v_product_id bigint;
  v_quantity integer;
  v_hsn_code text;
  v_product_name text;
  v_product_image_url text;
  v_order_items jsonb := '[]'::jsonb;
  v_legacy_items jsonb := '[]'::jsonb;
  v_canonical_items jsonb := '[]'::jsonb;
  v_item jsonb;
  v_product public.products%ROWTYPE;
  v_legacy_payload jsonb;
  v_request_payload jsonb;
  v_legacy_hash text;
  v_request_hash text;
  v_existing_hash text;
  v_existing_wallet_applied numeric;
  v_existing_amount_due numeric;
  v_existing_order_no text;
  v_existing_order_number text;
  v_order_id bigint;
  v_order_no text;
  v_order_total numeric;
  v_order_subtotal numeric;
  v_order_status text;
  v_payment_status text;
  v_order_customer_id uuid;
  v_row_count integer;
BEGIN
  IF p_customer_id IS NULL
     OR p_customer_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' THEN
    RAISE EXCEPTION USING MESSAGE = 'Authenticated customer is required.';
  END IF;
  v_customer_uuid := p_customer_id::uuid;

  SELECT lower(au.email), au.email_confirmed_at IS NOT NULL
  INTO v_auth_email, v_email_confirmed
  FROM auth.users AS au
  WHERE au.id = v_customer_uuid;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING MESSAGE = 'Authenticated customer is required.';
  END IF;

  v_customer_email := lower(nullif(btrim(p_customer_email), ''));
  IF v_customer_email IS NOT NULL
     AND v_customer_email IS DISTINCT FROM v_auth_email THEN
    RAISE EXCEPTION USING MESSAGE = 'Customer identity does not match.';
  END IF;

  IF p_customer_name IS NULL
     OR length(btrim(p_customer_name)) = 0
     OR length(btrim(p_customer_name)) > 100
     OR p_customer_phone IS NULL
     OR length(btrim(p_customer_phone)) = 0
     OR length(btrim(p_customer_phone)) > 20
     OR p_shipping_address IS NULL
     OR length(btrim(p_shipping_address)) = 0
     OR length(coalesce(btrim(p_landmark), '')) > 200
     OR p_pincode IS NULL
     OR p_pincode !~ '^[0-9]{6}$'
     OR p_payment_method IS NULL
     OR p_payment_method NOT IN ('cod', 'upi', 'card_at_home')
     OR p_idempotency_key IS NULL
     OR p_idempotency_key !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
     OR p_delivery_distance_meters IS NULL
     OR p_delivery_distance_meters < 0
     OR p_wallet_amount IS NULL
     OR p_wallet_amount::text IN ('NaN', 'Infinity', '-Infinity')
     OR p_wallet_amount < 0
     OR p_wallet_amount <> round(p_wallet_amount, 2) THEN
    RAISE EXCEPTION USING MESSAGE = 'Invalid order details.';
  END IF;

  IF p_delivery_distance_meters > 10000 THEN
    RAISE EXCEPTION USING MESSAGE = 'Delivery distance exceeds the 10 km limit.';
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION USING MESSAGE = 'Invalid order items.';
  END IF;
  IF jsonb_array_length(p_items) = 0 OR jsonb_array_length(p_items) > 100 THEN
    RAISE EXCEPTION USING MESSAGE = 'Invalid order items.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_items) AS requested(value)
    WHERE jsonb_typeof(requested.value) IS DISTINCT FROM 'object'
       OR jsonb_typeof(requested.value -> 'product_id') IS DISTINCT FROM 'number'
       OR jsonb_typeof(requested.value -> 'quantity') IS DISTINCT FROM 'number'
       OR coalesce(requested.value ->> 'product_id', '') !~ '^[1-9][0-9]{0,17}$'
       OR coalesce(requested.value ->> 'quantity', '') !~ '^[1-9][0-9]{0,8}$'
  ) THEN
    RAISE EXCEPTION USING MESSAGE = 'Invalid order items.';
  END IF;

  IF (
    SELECT count(*) <> count(DISTINCT requested.value ->> 'product_id')
    FROM jsonb_array_elements(p_items) AS requested(value)
  ) THEN
    RAISE EXCEPTION USING MESSAGE = 'Duplicate order items are not allowed.';
  END IF;

  FOR v_item IN
    SELECT requested.value
    FROM jsonb_array_elements(p_items) WITH ORDINALITY AS requested(value, ordinal)
    ORDER BY requested.ordinal
  LOOP
    v_product_id := (v_item ->> 'product_id')::bigint;
    v_quantity := (v_item ->> 'quantity')::integer;
    v_legacy_items := v_legacy_items || jsonb_build_array(
      jsonb_build_object(
        'product_id', v_product_id,
        'quantity', v_quantity
      )
    );
  END LOOP;

  SELECT coalesce(
    jsonb_agg(
      requested.value
      ORDER BY (requested.value ->> 'product_id')::bigint
    ),
    '[]'::jsonb
  )
  INTO v_canonical_items
  FROM jsonb_array_elements(v_legacy_items) AS requested(value);

  v_legacy_payload := jsonb_build_object(
    'customer_id', v_customer_uuid,
    'customer_name', coalesce(btrim(p_customer_name), ''),
    'customer_phone', coalesce(btrim(p_customer_phone), ''),
    'shipping_address', btrim(p_shipping_address),
    'landmark', coalesce(btrim(p_landmark), ''),
    'pincode', p_pincode,
    'payment_method', p_payment_method,
    'items', v_legacy_items
  );
  v_legacy_hash := encode(
    extensions.digest(convert_to(v_legacy_payload::text, 'UTF8'), 'sha256'),
    'hex'
  );
  v_request_payload := jsonb_build_object(
    'legacy_payload', v_legacy_payload,
    'delivery_distance_meters', p_delivery_distance_meters,
    'wallet_amount', p_wallet_amount,
    'customer_email', coalesce(v_auth_email, '')
  );
  v_request_hash := encode(
    extensions.digest(convert_to(v_request_payload::text, 'UTF8'), 'sha256'),
    'hex'
  );

  PERFORM pg_advisory_xact_lock(
    hashtextextended(v_customer_uuid::text || ':' || p_idempotency_key, 0)
  );

  SELECT
    o.id,
    coalesce(o.total, o.total_amount),
    coalesce(o.subtotal, 0),
    coalesce(o.status, o.order_status, 'pending')::text,
    coalesce(o.payment_status, 'pending')::text,
    o.idempotency_payload_hash,
    o.wallet_applied,
    o.amount_due,
    o.customer_id,
    o.order_no,
    o.order_number
  INTO
    v_order_id,
    v_order_total,
    v_order_subtotal,
    v_order_status,
    v_payment_status,
    v_existing_hash,
    v_existing_wallet_applied,
    v_existing_amount_due,
    v_order_customer_id,
    v_existing_order_no,
    v_existing_order_number
  FROM public.orders AS o
  WHERE o.customer_id = v_customer_uuid
    AND o.idempotency_key = p_idempotency_key
  FOR UPDATE;

  IF FOUND THEN
    IF v_existing_hash = v_request_hash THEN
      IF v_existing_wallet_applied IS NULL
         OR v_existing_amount_due IS NULL
         OR v_order_total IS NULL
         OR round(v_existing_wallet_applied + v_existing_amount_due, 2) <> round(v_order_total, 2) THEN
        RAISE EXCEPTION USING MESSAGE = 'Stored order settlement could not be verified.';
      END IF;
      v_wallet_applied := v_existing_wallet_applied;
      v_amount_due := v_existing_amount_due;
    ELSIF v_existing_hash = v_legacy_hash AND p_wallet_amount = 0 THEN
      IF EXISTS (
        SELECT 1
        FROM public.wallet_transactions AS wallet_tx
        WHERE wallet_tx.reference_id = v_order_id
           OR wallet_tx.reference_number IN (
             v_order_id::text,
             v_existing_order_no,
             v_existing_order_number
           )
      ) THEN
        RAISE EXCEPTION USING MESSAGE = 'Idempotency key was already used with different order details.';
      END IF;

      v_wallet_applied := coalesce(v_existing_wallet_applied, 0);
      v_amount_due := coalesce(v_existing_amount_due, v_order_total - v_wallet_applied);
      IF v_wallet_applied <> 0
         OR v_order_total IS NULL
         OR v_amount_due <> v_order_total THEN
        RAISE EXCEPTION USING MESSAGE = 'Stored order settlement could not be verified.';
      END IF;
    ELSE
      RAISE EXCEPTION USING MESSAGE = 'Idempotency key was already used with different order details.';
    END IF;

    RETURN QUERY
    SELECT
      v_order_id::text,
      v_order_total,
      v_order_subtotal,
      v_order_status,
      v_payment_status,
      v_wallet_applied,
      v_amount_due,
      v_order_customer_id;
    RETURN;
  END IF;

  FOR v_item IN
    SELECT requested.value
    FROM jsonb_array_elements(v_canonical_items) AS requested(value)
    ORDER BY (requested.value ->> 'product_id')::bigint
  LOOP
    v_product_id := (v_item ->> 'product_id')::bigint;
    v_quantity := (v_item ->> 'quantity')::integer;

    SELECT p.*
    INTO v_product
    FROM public.products AS p
    WHERE p.id = v_product_id
    FOR UPDATE;

    IF NOT FOUND OR v_product.is_active IS NOT TRUE OR v_product.is_deleted IS TRUE THEN
      RAISE EXCEPTION USING MESSAGE = 'A product in your cart is no longer available.';
    END IF;
    IF coalesce(v_product.stock, 0) < v_quantity THEN
      RAISE EXCEPTION USING MESSAGE = 'There is not enough stock for an item in your cart.';
    END IF;
    IF v_product.tenant_id IS NULL OR v_product.company_code IS NULL THEN
      RAISE EXCEPTION USING MESSAGE = 'Product ownership could not be verified.';
    END IF;

    IF v_tenant_id IS NULL THEN
      v_tenant_id := v_product.tenant_id;
      v_company_code := v_product.company_code;
    ELSIF v_tenant_id <> v_product.tenant_id
       OR v_company_code <> v_product.company_code THEN
      RAISE EXCEPTION USING MESSAGE = 'All order items must belong to the same store.';
    END IF;

    v_discount_percent := coalesce(
      v_product.discount_percent,
      v_product.discount_pct,
      v_product.discperc,
      v_product.discount,
      0
    );
    IF coalesce(v_product.mrp, 0) > 0
       AND v_discount_percent > 0
       AND v_discount_percent < 100
       AND (coalesce(v_product.sale_rate, 0) <= 0
            OR v_product.sale_rate >= v_product.mrp) THEN
      v_unit_price := round(
        v_product.mrp * (1 - v_discount_percent / 100),
        0
      );
    ELSIF coalesce(v_product.sale_rate, 0) > 0 THEN
      v_unit_price := v_product.sale_rate;
    ELSE
      v_unit_price := v_product.mrp;
    END IF;

    IF v_unit_price IS NULL OR v_unit_price <= 0 THEN
      RAISE EXCEPTION USING MESSAGE = 'A product price could not be verified.';
    END IF;

    v_product_name := coalesce(
      nullif(btrim(v_product.name), ''),
      nullif(btrim(v_product.item_name), ''),
      nullif(btrim(v_product.itname), '')
    );
    v_hsn_code := coalesce(
      nullif(btrim(v_product.hsn_code), ''),
      nullif(btrim(v_product.hsncode), '')
    );
    v_product_image_url := coalesce(
      nullif(btrim(v_product.image_url), ''),
      nullif(btrim(v_product.picture), ''),
      nullif(btrim(v_product.imagename), '')
    );
    IF v_product_name IS NULL THEN
      RAISE EXCEPTION USING MESSAGE = 'Product details could not be verified.';
    END IF;

    v_line_total := round(v_unit_price * v_quantity, 2);
    v_line_discount := round(
      greatest(0, coalesce(v_product.mrp, 0) - v_unit_price) * v_quantity,
      2
    );
    v_gst_percent := coalesce(v_product.gst_percent, v_product.gst_pct, v_product.gst);
    v_cess_percent := coalesce(v_product.cess_percent, v_product.cess_pct, v_product.cess, 0);

    IF v_gst_percent IS NULL THEN
      v_taxable_amount := NULL;
      v_gst_amount := NULL;
      v_cgst_amount := NULL;
      v_sgst_amount := NULL;
      v_cess_amount := NULL;
    ELSE
      IF v_gst_percent < 0 OR v_gst_percent > 100
         OR v_cess_percent < 0 OR v_cess_percent > 100 THEN
        RAISE EXCEPTION USING MESSAGE = 'Product tax details could not be verified.';
      END IF;
      v_taxable_amount := round(
        v_line_total / (1 + (v_gst_percent + v_cess_percent) / 100),
        2
      );
      v_cess_amount := round(v_taxable_amount * v_cess_percent / 100, 2);
      v_gst_amount := v_line_total - v_taxable_amount - v_cess_amount;
      v_cgst_amount := round(v_gst_amount / 2, 2);
      v_sgst_amount := v_gst_amount - v_cgst_amount;
      v_cgst_total := v_cgst_total + v_cgst_amount;
      v_sgst_total := v_sgst_total + v_sgst_amount;
      v_cess_total := v_cess_total + v_cess_amount;
    END IF;

    v_subtotal := v_subtotal + v_line_total;
    v_discount := v_discount + v_line_discount;
    v_order_items := v_order_items || jsonb_build_array(jsonb_build_object(
      'product_id', v_product_id,
      'name', v_product_name,
      'image_url', v_product_image_url,
      'quantity', v_quantity,
      'mrp', v_product.mrp,
      'unit_price', v_unit_price,
      'line_total', v_line_total,
      'discount_amount', v_line_discount,
      'taxable_amount', v_taxable_amount,
      'gst_percent', v_gst_percent,
      'cgst_amount', v_cgst_amount,
      'sgst_amount', v_sgst_amount,
      'igst_amount', 0,
      'cess_percent', v_cess_percent,
      'cess_amount', v_cess_amount,
      'hsn_code', v_hsn_code
    ));
  END LOOP;

  v_subtotal := round(v_subtotal, 2);
  v_discount := round(v_discount, 2);
  v_delivery_charge := CASE WHEN v_subtotal < 499 THEN 20 ELSE 0 END;
  v_total := round(v_subtotal + v_delivery_charge, 2);
  v_wallet_applied := p_wallet_amount;

  IF v_wallet_applied > v_total THEN
    RAISE EXCEPTION USING MESSAGE = 'Wallet redemption exceeds the order total.';
  END IF;
  v_amount_due := round(v_total - v_wallet_applied, 2);

  IF v_auth_email IS NOT NULL AND v_email_confirmed THEN
    SELECT count(*)
    INTO v_customer_user_count
    FROM public.users AS u
    WHERE lower(u.email) = v_auth_email
      AND u.is_active IS TRUE;

    IF v_customer_user_count = 1 THEN
      SELECT u.id, u.tenant_id, u.company_code
      INTO v_customer_user_id, v_user_tenant_id, v_user_company_code
      FROM public.users AS u
      WHERE lower(u.email) = v_auth_email
        AND u.is_active IS TRUE;

      IF v_user_tenant_id IS DISTINCT FROM v_tenant_id
         OR v_user_company_code IS DISTINCT FROM v_company_code THEN
        v_customer_user_id := NULL;
      END IF;
    END IF;
  END IF;

  IF v_wallet_applied > 0 THEN
    IF v_customer_user_id IS NULL THEN
      RAISE EXCEPTION USING MESSAGE = 'Wallet customer account could not be matched.';
    END IF;

    SELECT count(*)
    INTO v_wallet_count
    FROM public.wallet_master AS w
    WHERE w.user_id = v_customer_user_id
      AND w.tenant_id = v_tenant_id
      AND w.company_code = v_company_code
      AND w.is_active IS TRUE;

    IF v_wallet_count <> 1 THEN
      RAISE EXCEPTION USING MESSAGE = 'Wallet customer account could not be matched.';
    END IF;

    SELECT w.id, coalesce(w.balance, 0)
    INTO v_wallet_id, v_wallet_balance
    FROM public.wallet_master AS w
    WHERE w.user_id = v_customer_user_id
      AND w.tenant_id = v_tenant_id
      AND w.company_code = v_company_code
      AND w.is_active IS TRUE
    FOR UPDATE;

    IF NOT FOUND OR v_wallet_balance < v_wallet_applied THEN
      RAISE EXCEPTION USING MESSAGE = 'Insufficient wallet balance.';
    END IF;
  END IF;

  INSERT INTO public.orders AS inserted_order (
    tenant_id,
    company_code,
    user_id,
    customer_id,
    customer_name,
    user_mobile,
    customer_phone,
    delivery_address,
    shipping_address,
    landmark,
    pincode,
    items,
    subtotal,
    discount,
    delivery_charge,
    delivery_distance_meters,
    cgst_amount,
    sgst_amount,
    igst_amount,
    cess_amount,
    total_gst,
    total,
    total_amount,
    wallet_applied,
    amount_due,
    payment_method,
    payment_mode,
    payment_status,
    status,
    order_status,
    idempotency_key,
    idempotency_payload_hash
  )
  VALUES (
    v_tenant_id,
    v_company_code,
    v_customer_user_id,
    v_customer_uuid,
    btrim(p_customer_name),
    btrim(p_customer_phone),
    btrim(p_customer_phone),
    btrim(p_shipping_address),
    btrim(p_shipping_address),
    coalesce(btrim(p_landmark), ''),
    p_pincode,
    v_order_items,
    v_subtotal,
    v_discount,
    v_delivery_charge,
    p_delivery_distance_meters,
    v_cgst_total,
    v_sgst_total,
    0,
    v_cess_total,
    v_cgst_total + v_sgst_total,
    v_total,
    v_total,
    v_wallet_applied,
    v_amount_due,
    p_payment_method,
    p_payment_method,
    CASE WHEN v_amount_due = 0 THEN 'paid' ELSE 'pending' END,
    'pending',
    'pending',
    p_idempotency_key,
    v_request_hash
  )
  RETURNING inserted_order.id, inserted_order.order_no
  INTO v_order_id, v_order_no;

  FOR v_item IN
    SELECT requested.value
    FROM jsonb_array_elements(v_canonical_items) AS requested(value)
    ORDER BY (requested.value ->> 'product_id')::bigint
  LOOP
    v_product_id := (v_item ->> 'product_id')::bigint;
    v_quantity := (v_item ->> 'quantity')::integer;

    UPDATE public.products AS p
    SET stock = p.stock - v_quantity,
        updated_at = now()
    WHERE p.id = v_product_id
      AND p.stock >= v_quantity;
    GET DIAGNOSTICS v_row_count = ROW_COUNT;
    IF v_row_count <> 1 THEN
      RAISE EXCEPTION USING MESSAGE = 'There is not enough stock for an item in your cart.';
    END IF;
  END LOOP;

  IF v_wallet_applied > 0 THEN
    UPDATE public.wallet_master AS w
    SET balance = w.balance - v_wallet_applied,
        updated_at = now()
    WHERE w.id = v_wallet_id
      AND w.balance >= v_wallet_applied
    RETURNING w.balance INTO v_wallet_closing_balance;
    IF NOT FOUND THEN
      RAISE EXCEPTION USING MESSAGE = 'Insufficient wallet balance.';
    END IF;

    INSERT INTO public.wallet_transactions (
      tenant_id,
      company_code,
      wallet_id,
      user_id,
      amount,
      type,
      reason,
      reference_id,
      reference_number,
      opening_balance,
      closing_balance,
      narration,
      status,
      entry_type,
      currency,
      reference_type
    )
    VALUES (
      v_tenant_id,
      v_company_code,
      v_wallet_id,
      v_customer_user_id,
      v_wallet_applied,
      'debit',
      'order',
      v_order_id,
      coalesce(v_order_no, v_order_id::text),
      v_wallet_balance,
      v_wallet_closing_balance,
      'Wallet redeemed against NM Mart order',
      'success',
      'debit',
      'INR',
      'order'
    );
  END IF;

  RETURN QUERY
  SELECT
    v_order_id::text,
    v_total,
    v_subtotal,
    'pending'::text,
    CASE WHEN v_amount_due = 0 THEN 'paid'::text ELSE 'pending'::text END,
    v_wallet_applied,
    v_amount_due,
    v_customer_uuid;
END;
$function$;

REVOKE ALL ON FUNCTION public.place_app_order_with_wallet(
  text, text, text, text, text, text, text, text, jsonb, bigint, numeric, text
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.place_app_order_with_wallet(
  text, text, text, text, text, text, text, text, jsonb, bigint, numeric, text
) TO service_role;

COMMIT;

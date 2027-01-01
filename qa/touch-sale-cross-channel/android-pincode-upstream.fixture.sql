BEGIN;

CREATE OR REPLACE FUNCTION public.enforce_delivery_pincode_allowlist()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
BEGIN
  IF NEW.idempotency_key IS NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.pincode IS NULL
     OR btrim(NEW.pincode) NOT IN ('212206', '212207') THEN
    RAISE EXCEPTION USING
      MESSAGE = 'Delivery is currently available only for PIN codes 212206 and 212207.';
  END IF;

  NEW.pincode := btrim(NEW.pincode);
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS orders_delivery_pincode_allowlist ON public.orders;
CREATE TRIGGER orders_delivery_pincode_allowlist
BEFORE INSERT ON public.orders
FOR EACH ROW
EXECUTE FUNCTION public.enforce_delivery_pincode_allowlist();

CREATE OR REPLACE FUNCTION public.place_app_order_with_pincode(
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
SET search_path = pg_catalog, public, auth, extensions, pg_temp
AS $function$
DECLARE
  v_result record;
BEGIN
  IF p_pincode IS NULL
     OR btrim(p_pincode) NOT IN ('212206', '212207') THEN
    RAISE EXCEPTION USING
      MESSAGE = 'Delivery is currently available only for PIN codes 212206 and 212207.';
  END IF;
  IF p_delivery_distance_meters < 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'Invalid order details.';
  END IF;

  FOR v_result IN
    SELECT *
    FROM public.place_app_order_with_wallet(
      p_customer_id,
      p_customer_name,
      p_customer_phone,
      p_shipping_address,
      p_landmark,
      p_pincode,
      p_payment_method,
      p_idempotency_key,
      p_items,
      0,
      p_wallet_amount,
      p_customer_email
    )
  LOOP
    -- The legacy RPC requires a verified distance; replace its temporary value with the optional app value.
    UPDATE public.orders AS o
    SET delivery_distance_meters = p_delivery_distance_meters
    WHERE o.id = v_result.id::bigint
      AND o.customer_id = p_customer_id::uuid
      AND o.delivery_distance_meters = 0;

    id := v_result.id;
    total := v_result.total;
    subtotal := v_result.subtotal;
    status := v_result.status;
    payment_status := v_result.payment_status;
    wallet_applied := v_result.wallet_applied;
    amount_due := v_result.amount_due;
    customer_id := v_result.customer_id;
    RETURN NEXT;
  END LOOP;
END;
$function$;

REVOKE ALL ON FUNCTION public.place_app_order_with_pincode(
  text, text, text, text, text, text, text, text, jsonb, bigint, numeric, text
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.place_app_order_with_pincode(
  text, text, text, text, text, text, text, text, jsonb, bigint, numeric, text
) TO service_role;

COMMIT;

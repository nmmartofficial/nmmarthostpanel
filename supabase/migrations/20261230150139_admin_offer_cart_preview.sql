-- Staff-only, read-only cart simulator. No reference from order placement.
CREATE FUNCTION public.admin_offer_cart_preview(
  p_tenant bigint, p_company text, p_items jsonb,
  p_kind text, p_value bigint, p_min_paise bigint, p_cap_paise bigint
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_item jsonb;
  v_barcode text;
  v_seen text[] := ARRAY[]::text[];
  v_qty integer;
  v_product record;
  v_unit numeric;
  v_line bigint;
  v_subtotal bigint := 0;
  v_discount bigint := 0;
  v_lines jsonb := '[]'::jsonb;
BEGIN
  IF (SELECT auth.uid()) IS NULL OR NOT coalesce(nm_access.is_admin(p_tenant, p_company), false) THEN
    RAISE EXCEPTION 'Preview requires store administrator access' USING ERRCODE = '42501';
  END IF;

  IF jsonb_typeof(p_items) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Add at least one item to preview' USING ERRCODE = '22023';
  END IF;
  IF jsonb_array_length(p_items) NOT BETWEEN 1 AND 12 THEN
    RAISE EXCEPTION 'Add 1 to 12 items to preview' USING ERRCODE = '22023';
  END IF;
  IF p_kind IS NULL OR p_kind NOT IN ('percentage','fixed')
     OR p_value IS NULL OR p_value NOT BETWEEN 1 AND (CASE WHEN p_kind='percentage' THEN 10000 ELSE 100000000 END)
     OR p_min_paise IS NULL OR p_min_paise NOT BETWEEN 0 AND 100000000
     OR (p_cap_paise IS NOT NULL AND p_cap_paise NOT BETWEEN 1 AND 100000000) THEN
    RAISE EXCEPTION 'Check the offer value, minimum and optional cap' USING ERRCODE = '22023';
  END IF;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items) LOOP
    v_barcode := btrim(v_item->>'barcode');
    IF v_barcode IS NULL OR length(v_barcode) NOT BETWEEN 1 AND 64
       OR coalesce(v_item->>'quantity','') !~ '^[1-9][0-9]?$' THEN
      RAISE EXCEPTION 'Enter a barcode and a quantity from 1 to 99 for each item' USING ERRCODE = '22023';
    END IF;
    IF v_barcode = ANY(v_seen) THEN
      RAISE EXCEPTION 'Use one row per barcode and adjust its quantity' USING ERRCODE = '22023';
    END IF;
    v_seen := array_append(v_seen,v_barcode);
    v_qty := (v_item->>'quantity')::integer;

    BEGIN
      SELECT p.name,p.stock,p.mrp,p.sale_rate,p.hsn_code,p.gst_percent,
        p.is_active,p.is_deleted,coalesce(p.discount_percent,p.discount_pct,p.discperc,p.discount,0) AS pct
      INTO STRICT v_product
      FROM public.products p
      WHERE p.tenant_id=p_tenant AND p.company_code=p_company AND p.barcode=v_barcode;
    EXCEPTION
      WHEN no_data_found THEN
        RAISE EXCEPTION 'Barcode % was not found in this store',v_barcode USING ERRCODE = '22023';
      WHEN too_many_rows THEN
        RAISE EXCEPTION 'Barcode % matches more than one item',v_barcode USING ERRCODE = '22023';
    END;
    IF v_product.is_active IS NOT TRUE OR v_product.is_deleted IS TRUE
       OR v_product.stock IS NULL OR v_product.stock >= 'Infinity'::numeric OR v_product.stock < v_qty
       OR nullif(btrim(v_product.hsn_code),'') IS NULL OR v_product.gst_percent IS NULL
       OR v_product.gst_percent < 0 OR v_product.gst_percent >= 'Infinity'::numeric THEN
      RAISE EXCEPTION 'Barcode % is unavailable at this quantity or is missing catalog details',v_barcode USING ERRCODE = '22023';
    END IF;
    v_unit := CASE
      WHEN v_product.mrp>0 AND v_product.pct>0 AND v_product.pct<100
        AND (coalesce(v_product.sale_rate,0)<=0 OR v_product.sale_rate>=v_product.mrp)
        THEN round(v_product.mrp*(1-v_product.pct/100),0)
      WHEN v_product.sale_rate>0 THEN v_product.sale_rate
      ELSE v_product.mrp END;
    IF v_unit IS NULL OR v_unit <= 0 OR v_unit > 1000000 THEN
      RAISE EXCEPTION 'Barcode % has no valid selling price',v_barcode USING ERRCODE = '22023';
    END IF;
    v_line := round(v_unit*v_qty*100)::bigint;
    v_subtotal := v_subtotal + v_line;
    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      'barcode',v_barcode,'name',v_product.name,'quantity',v_qty,'line_paise',v_line));
  END LOOP;

  IF v_subtotal >= p_min_paise THEN
    v_discount := CASE WHEN p_kind='fixed' THEN p_value
      ELSE round(v_subtotal::numeric*p_value/10000)::bigint END;
    v_discount := least(v_discount,v_subtotal,coalesce(p_cap_paise,v_subtotal));
  END IF;
  RETURN jsonb_build_object('items',v_lines,'subtotal_paise',v_subtotal,
    'minimum_met',v_subtotal>=p_min_paise,'discount_paise',v_discount,'total_paise',v_subtotal-v_discount);
END
$$;
REVOKE ALL ON FUNCTION public.admin_offer_cart_preview(bigint,text,jsonb,text,bigint,bigint,bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_offer_cart_preview(bigint,text,jsonb,text,bigint,bigint,bigint) TO authenticated;

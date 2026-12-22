-- This prepares a separately scoped, local counter GST profile.
-- Production seller GSTIN is supplied in AppHost configuration, not in source.
SET LOCAL lock_timeout='3s';
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS pos_seller_gstin varchar(15),
  ADD COLUMN IF NOT EXISTS pos_supply_state varchar(2);

DO $migration$
DECLARE
  d text := pg_get_functiondef('nm_settlement.place_pos_order_v2(jsonb)'::regprocedure);
  target text;
  edits text[][] := ARRAY[
    ARRAY['  v_target_matches BOOLEAN;', $edit$  v_target_matches BOOLEAN;
  v_local_gstin text;
  v_local_cgst numeric;
  v_local_sgst numeric;$edit$],
    ARRAY['  FOR v_item IN', $edit$  IF v_tenant_id=1 AND v_company_code='NMM001' THEN
    SELECT upper(btrim(value, ' "')) INTO v_local_gstin FROM public.app_config
     WHERE tenant_id=v_tenant_id AND company_code=v_company_code
       AND key='pos_local_gstin' AND is_active IS TRUE;
    IF v_local_gstin IS NOT NULL AND v_local_gstin !~ '^09[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]Z[0-9A-Z]$' THEN
      RAISE EXCEPTION 'POS_LOCAL_GST_SETUP_INVALID';
    END IF;
  END IF;

  FOR v_item IN$edit$],
    ARRAY['    v_stock := COALESCE(v_product.stock, 0);', $edit$    IF v_local_gstin IS NOT NULL AND greatest(coalesce(v_product.cess_percent,0),coalesce(v_product.cess,0))<>0 THEN
      RAISE EXCEPTION 'POS_LOCAL_GST_CESS_REVIEW';
    END IF;
    v_stock := COALESCE(v_product.stock, 0);$edit$],
    ARRAY['  v_delivery_charge := v_subtotal * v_delivery_percent / 100;', $edit$  v_delivery_charge := v_subtotal * v_delivery_percent / 100;
  IF v_local_gstin IS NOT NULL AND v_delivery_charge<>0 THEN
    RAISE EXCEPTION 'POS_LOCAL_GST_SERVICE_REVIEW';
  END IF;$edit$],
    ARRAY['  INSERT INTO public.orders (', $edit$  IF v_local_gstin IS NOT NULL THEN
    v_local_cgst := round(v_total_gst/2,2);
    v_local_sgst := v_total_gst-v_local_cgst;
  END IF;

  INSERT INTO public.orders ($edit$],
    ARRAY[$edit$    total_gst,
    gst_pricing_mode,$edit$, $edit$    total_gst,
    pos_seller_gstin,
    pos_supply_state,
    cgst_amount,
    sgst_amount,
    igst_amount,
    cess_amount,
    gst_pricing_mode,$edit$],
    ARRAY[$edit$    v_total_gst,
    v_gst_mode,$edit$, $edit$    v_total_gst,
    v_local_gstin,
    CASE WHEN v_local_gstin IS NOT NULL THEN '09' END,
    v_local_cgst,
    v_local_sgst,
    CASE WHEN v_local_gstin IS NOT NULL THEN 0 END,
    CASE WHEN v_local_gstin IS NOT NULL THEN 0 END,
    v_gst_mode,$edit$]
  ];
  pair text[];
BEGIN
  IF md5(d)<>'c6ab905e8f80b0c4172aa7b7f971ceef' THEN
    RAISE EXCEPTION 'Unexpected AppHost POS engine; local tax patch not applied';
  END IF;
  FOREACH pair SLICE 1 IN ARRAY edits LOOP
    target := pair[1];
    IF strpos(d,target)=0 OR length(d)-length(replace(d,target,''))<>length(target)
    THEN RAISE EXCEPTION 'POS local GST migration anchor mismatch'; END IF;
    d := replace(d,target,pair[2]);
  END LOOP;
  EXECUTE d;
END
$migration$;

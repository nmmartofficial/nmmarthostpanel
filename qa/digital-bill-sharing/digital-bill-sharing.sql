-- Additive. Requires the installed POS saved bill/read permissions and partial-return migrations.
BEGIN;
SET LOCAL lock_timeout='3s';

CREATE TABLE nm_settlement.digital_bill_links (
  order_id bigint PRIMARY KEY REFERENCES public.orders(id) ON DELETE RESTRICT,
  tenant_id bigint NOT NULL,
  company_code text NOT NULL,
  token_hash bytea NOT NULL UNIQUE CHECK(octet_length(token_hash)=32),
  invoice jsonb NOT NULL,
  issued_by uuid NOT NULL,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  initiated_at timestamptz,
  initiated_by uuid
);
ALTER TABLE nm_settlement.digital_bill_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON nm_settlement.digital_bill_links FROM PUBLIC,anon,authenticated;

CREATE FUNCTION nm_settlement.digital_bill_current(o public.orders)
RETURNS boolean LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT o.order_type='pos_counter' AND o.cashier_admin_user_id IS NOT NULL
    AND o.payment_status='paid' AND COALESCE(o.order_status,'') NOT IN ('cancelled','canceled','returned','void','voided')
    AND NOT COALESCE(o.is_deleted,false)
    AND NOT EXISTS(SELECT 1 FROM public.pos_returns r WHERE r.order_id=o.id AND r.status='accepted')
$$;

-- Explicit allowlists: public pages never receive names, mobiles, address, costs, references,
-- customer IDs, order IDs, raw order metadata or payment splits.
CREATE FUNCTION nm_settlement.digital_bill_public_payload(v jsonb)
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path='' AS $$
  SELECT jsonb_build_object(
    'billNumber',v->'order_number','createdAt',v->'created_at','totalAmount',v->'total_amount',
    'subtotal',v->'subtotal','discount',v->'discount','deliveryCharge',v->'delivery_charge','roundOff',v->'round_off',
    'cgstAmount',v->'cgst_amount','sgstAmount',v->'sgst_amount','igstAmount',v->'igst_amount',
    'cessAmount',v->'cess_amount','totalGst',v->'total_gst','sellerGstin',v->'pos_seller_gstin',
    'paymentMethod',v->'payment_method','paymentStatus',v->'payment_status','paidAmount',v->'total_amount',
    'items',coalesce((SELECT jsonb_agg(jsonb_build_object('name',i->'product_name','quantity',i->'quantity',
      'rate',i->'rate','gstPercent',i->'gst_percent','gstAmount',i->'gst_amount','total',i->'total') ORDER BY n)
      FROM jsonb_array_elements(v->'items') WITH ORDINALITY t(i,n)),'[]'::jsonb)
  )
$$;
REVOKE ALL ON FUNCTION nm_settlement.digital_bill_current(public.orders),nm_settlement.digital_bill_public_payload(jsonb) FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.admin_digital_bill_status(p_tenant_id bigint,p_company_code text,p_order_ids bigint[])
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE own_only bigint:=nm_settlement.pos_bill_reader(p_tenant_id,p_company_code);
BEGIN
  IF coalesce(cardinality(p_order_ids),0)>51 THEN RAISE EXCEPTION 'DIGITAL_BILL_INVALID'; END IF;
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('id',o.id::text,
    'eligible',coalesce(nm_settlement.digital_bill_current(o),false),
    'expiresAt',CASE WHEN l.revoked_at IS NULL AND l.expires_at>now() THEN l.expires_at END,
    'shareStatus',CASE WHEN l.revoked_at IS NULL AND l.expires_at>now() AND l.initiated_at IS NOT NULL THEN 'initiated' ELSE 'pending' END)),
    '[]'::jsonb)
    FROM public.orders o LEFT JOIN nm_settlement.digital_bill_links l ON (l.order_id,l.tenant_id,l.company_code)=(o.id,o.tenant_id,o.company_code)
    WHERE o.id=ANY(p_order_ids) AND o.tenant_id=p_tenant_id AND o.company_code=p_company_code
      AND o.order_type='pos_counter' AND o.cashier_admin_user_id IS NOT NULL
      AND (own_only IS NULL OR o.cashier_admin_user_id=own_only));
END $$;

CREATE FUNCTION public.admin_digital_bill_link(p_tenant_id bigint,p_company_code text,p_order_id bigint,p_action text,p_current_token text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE own_only bigint:=nm_settlement.pos_bill_reader(p_tenant_id,p_company_code); o public.orders%ROWTYPE;
  v jsonb; token text; until_at timestamptz; actor uuid:=auth.uid();
BEGIN
  IF actor IS NULL THEN RAISE EXCEPTION 'DIGITAL_BILL_NOT_AVAILABLE'; END IF;
  SELECT * INTO o FROM public.orders b
    WHERE b.id=p_order_id AND b.tenant_id=p_tenant_id AND b.company_code=p_company_code
      AND b.order_type='pos_counter' AND b.cashier_admin_user_id IS NOT NULL
      AND (own_only IS NULL OR b.cashier_admin_user_id=own_only)
    FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'DIGITAL_BILL_NOT_AVAILABLE'; END IF;
  IF p_action='revoke' THEN
    UPDATE nm_settlement.digital_bill_links SET revoked_at=now()
      WHERE order_id=o.id AND tenant_id=o.tenant_id AND company_code=o.company_code AND revoked_at IS NULL;
    RETURN jsonb_build_object('id',o.id::text,'status','revoked');
  END IF;
  IF nm_settlement.digital_bill_current(o) IS DISTINCT FROM true THEN RAISE EXCEPTION 'DIGITAL_BILL_NOT_AVAILABLE'; END IF;
  IF p_action='mark' THEN
    UPDATE nm_settlement.digital_bill_links SET initiated_at=coalesce(initiated_at,now()),initiated_by=coalesce(initiated_by,actor)
      WHERE order_id=o.id AND tenant_id=o.tenant_id AND company_code=o.company_code AND revoked_at IS NULL AND expires_at>now()
        AND length(p_current_token)=64 AND p_current_token ~ '^[0-9a-f]{64}$'
        AND token_hash=sha256(convert_to(p_current_token,'UTF8'));
    IF NOT FOUND THEN RAISE EXCEPTION 'DIGITAL_BILL_NOT_AVAILABLE'; END IF;
    RETURN jsonb_build_object('id',o.id::text,'status','initiated');
  END IF;
  IF p_action IS DISTINCT FROM 'issue' THEN RAISE EXCEPTION 'DIGITAL_BILL_INVALID'; END IF;
  v:=public.pos_saved_bill_invoice(p_tenant_id,p_company_code,p_order_id);
  IF v->>'id' IS DISTINCT FROM o.id::text OR nullif(btrim(v->>'order_number'),'') IS NULL
    OR o.total_amount IS NULL OR o.total_amount<0 OR jsonb_typeof(v->'items') IS DISTINCT FROM 'array'
    OR jsonb_array_length(v->'items') NOT BETWEEN 1 AND 1000
    OR EXISTS (SELECT 1 FROM jsonb_array_elements(v->'items') i
      WHERE coalesce(btrim(i->>'product_name'),'')='' OR i->>'quantity' IS NULL
        OR i->>'rate' IS NULL OR i->>'total' IS NULL)
  THEN RAISE EXCEPTION 'DIGITAL_BILL_INCOMPLETE'; END IF;
  -- Two server-generated random UUIDs give 244 unpredictable bits; only a SHA-256 digest persists.
  token:=replace(gen_random_uuid()::text || gen_random_uuid()::text,'-','');
  until_at:=now()+interval '7 days';
  INSERT INTO nm_settlement.digital_bill_links(order_id,tenant_id,company_code,token_hash,invoice,issued_by,expires_at)
    VALUES(o.id,o.tenant_id,o.company_code,sha256(convert_to(token,'UTF8')),nm_settlement.digital_bill_public_payload(v),actor,until_at)
    ON CONFLICT(order_id) DO UPDATE SET token_hash=excluded.token_hash,invoice=excluded.invoice,issued_by=excluded.issued_by,
      expires_at=excluded.expires_at,revoked_at=NULL,initiated_at=NULL,initiated_by=NULL;
  RETURN jsonb_build_object('id',o.id::text,'token',token,'expiresAt',until_at);
END $$;

CREATE FUNCTION public.read_digital_bill(p_token text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT l.invoice FROM nm_settlement.digital_bill_links l
    JOIN public.orders o ON (o.id,o.tenant_id,o.company_code)=(l.order_id,l.tenant_id,l.company_code)
    WHERE length(p_token)=64 AND p_token ~ '^[0-9a-f]{64}$'
      AND l.token_hash=sha256(convert_to(p_token,'UTF8'))
      AND l.revoked_at IS NULL AND l.expires_at>now()
      AND nm_settlement.digital_bill_current(o)
      AND EXISTS(SELECT 1 FROM public.companies c WHERE c.id=o.tenant_id AND c.company_code=o.company_code
        AND c.is_active AND c.status='active')
$$;
REVOKE ALL ON FUNCTION public.admin_digital_bill_status(bigint,text,bigint[]),public.admin_digital_bill_link(bigint,text,bigint,text,text),public.read_digital_bill(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.admin_digital_bill_status(bigint,text,bigint[]),public.admin_digital_bill_link(bigint,text,bigint,text,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.read_digital_bill(text) TO anon,authenticated;
COMMIT;

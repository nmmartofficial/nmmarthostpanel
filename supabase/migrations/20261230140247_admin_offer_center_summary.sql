-- Read-only snapshot for the existing admin offer editors.
CREATE FUNCTION public.admin_offer_center_summary(p_tenant bigint, p_company text)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  checked_at timestamptz := pg_catalog.now();
  summary jsonb;
BEGIN
  IF (SELECT auth.uid()) IS NULL OR
     NOT coalesce(nm_access.is_admin(p_tenant, p_company), false) THEN
    RAISE EXCEPTION 'Offer Center requires store administrator access' USING ERRCODE = '42501';
  END IF;

  WITH kinds(kind) AS (VALUES ('coupons'), ('combos'), ('offers')),
  rows AS (
    SELECT 'coupons'::text AS kind, is_active AS enabled, valid_from AS starts, valid_to AS ends,
      coalesce(usage_limit > 0 AND coalesce(used_count, 0) >= usage_limit, false) AS exhausted
    FROM public.coupons WHERE tenant_id = p_tenant AND company_code = p_company
    UNION ALL
    SELECT 'combos', is_active, starts_at, ends_at, false
    FROM public.combo_offers WHERE tenant_id = p_tenant AND company_code = p_company
    UNION ALL
    SELECT 'offers', is_active, valid_from, valid_to, false
    FROM public.offers_master WHERE tenant_id = p_tenant AND company_code = p_company
  ), states AS (
    SELECT kind, CASE
      WHEN enabled IS NOT TRUE THEN 'inactive'
      WHEN ends <= starts THEN 'invalid'
      WHEN ends <= checked_at THEN 'ended'
      WHEN exhausted THEN 'exhausted'
      WHEN starts > checked_at THEN 'scheduled'
      ELSE 'in_window'
    END AS state FROM rows
  ), counts AS (
    SELECT k.kind, jsonb_build_object(
      'in_window', count(*) FILTER (WHERE s.state = 'in_window'),
      'scheduled', count(*) FILTER (WHERE s.state = 'scheduled'),
      'inactive', count(*) FILTER (WHERE s.state = 'inactive'),
      'ended', count(*) FILTER (WHERE s.state = 'ended'),
      'invalid', count(*) FILTER (WHERE s.state = 'invalid'),
      'exhausted', count(*) FILTER (WHERE s.state = 'exhausted')
    ) AS counts
    FROM kinds k LEFT JOIN states s USING (kind) GROUP BY k.kind
  )
  SELECT jsonb_object_agg(kind, counts) INTO summary FROM counts;
  RETURN summary;
END
$$;

REVOKE ALL ON FUNCTION public.admin_offer_center_summary(bigint, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_offer_center_summary(bigint, text) TO authenticated;

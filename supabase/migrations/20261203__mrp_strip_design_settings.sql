BEGIN;

CREATE TABLE IF NOT EXISTS public.mrp_strip_design_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id BIGINT NOT NULL,
  company_code TEXT NOT NULL CHECK (BTRIM(company_code) <> ''),
  design JSONB NOT NULL CHECK (jsonb_typeof(design) = 'object'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT mrp_strip_design_settings_store_unique UNIQUE (tenant_id, company_code)
);

ALTER TABLE public.mrp_strip_design_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.mrp_strip_design_settings FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.mrp_strip_design_settings TO authenticated;

DROP POLICY IF EXISTS mrp_strip_design_settings_store_read
  ON public.mrp_strip_design_settings;
CREATE POLICY mrp_strip_design_settings_store_read
  ON public.mrp_strip_design_settings
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.admin_users AS admin_user
      WHERE admin_user.auth_user_id = auth.uid()
        AND admin_user.tenant_id = mrp_strip_design_settings.tenant_id
        AND admin_user.company_code = mrp_strip_design_settings.company_code
        AND admin_user.is_active IS TRUE
        AND LOWER(COALESCE(admin_user.status, '')) = 'active'
        AND LOWER(BTRIM(COALESCE(admin_user.role, ''))) IN (
          'super_admin', 'admin', 'manager', 'inventory_head'
        )
    )
  );

DROP POLICY IF EXISTS mrp_strip_design_settings_store_insert
  ON public.mrp_strip_design_settings;
CREATE POLICY mrp_strip_design_settings_store_insert
  ON public.mrp_strip_design_settings
  FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.admin_users AS admin_user
      WHERE admin_user.auth_user_id = auth.uid()
        AND admin_user.tenant_id = mrp_strip_design_settings.tenant_id
        AND admin_user.company_code = mrp_strip_design_settings.company_code
        AND admin_user.is_active IS TRUE
        AND LOWER(COALESCE(admin_user.status, '')) = 'active'
        AND LOWER(BTRIM(COALESCE(admin_user.role, ''))) IN (
          'super_admin', 'admin', 'manager', 'inventory_head'
        )
    )
  );

DROP POLICY IF EXISTS mrp_strip_design_settings_store_update
  ON public.mrp_strip_design_settings;
CREATE POLICY mrp_strip_design_settings_store_update
  ON public.mrp_strip_design_settings
  FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.admin_users AS admin_user
      WHERE admin_user.auth_user_id = auth.uid()
        AND admin_user.tenant_id = mrp_strip_design_settings.tenant_id
        AND admin_user.company_code = mrp_strip_design_settings.company_code
        AND admin_user.is_active IS TRUE
        AND LOWER(COALESCE(admin_user.status, '')) = 'active'
        AND LOWER(BTRIM(COALESCE(admin_user.role, ''))) IN (
          'super_admin', 'admin', 'manager', 'inventory_head'
        )
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.admin_users AS admin_user
      WHERE admin_user.auth_user_id = auth.uid()
        AND admin_user.tenant_id = mrp_strip_design_settings.tenant_id
        AND admin_user.company_code = mrp_strip_design_settings.company_code
        AND admin_user.is_active IS TRUE
        AND LOWER(COALESCE(admin_user.status, '')) = 'active'
        AND LOWER(BTRIM(COALESCE(admin_user.role, ''))) IN (
          'super_admin', 'admin', 'manager', 'inventory_head'
        )
    )
  );

COMMIT;

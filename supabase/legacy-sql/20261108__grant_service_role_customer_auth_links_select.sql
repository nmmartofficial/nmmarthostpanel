BEGIN;

GRANT SELECT ON TABLE public.customer_auth_links TO service_role;

COMMIT;

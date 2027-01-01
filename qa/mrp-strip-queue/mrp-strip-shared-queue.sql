BEGIN;
CREATE TABLE public.mrp_strip_shared_queue (
 tenant_id bigint NOT NULL,
 company_code text NOT NULL CHECK (btrim(company_code)<>''),
 revision bigint NOT NULL CHECK (revision BETWEEN 1 AND 9007199254740991),
 queue jsonb NOT NULL CHECK (jsonb_typeof(queue)='array' AND jsonb_array_length(queue)<=500),
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,company_code)
);
ALTER TABLE public.mrp_strip_shared_queue ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mrp_strip_shared_queue FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.mrp_strip_queue_exchange(
 p_tenant_id bigint,p_company_code text,p_expected_revision bigint DEFAULT NULL,p_queue jsonb DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
 actor uuid:=auth.uid();
 result public.mrp_strip_shared_queue;
 conflict boolean:=false;
BEGIN
 IF actor IS NULL OR NOT EXISTS (
   SELECT 1 FROM public.admin_users a WHERE a.auth_user_id=actor AND a.tenant_id=p_tenant_id
    AND a.company_code=p_company_code AND a.is_active IS TRUE AND lower(coalesce(a.status,''))='active'
    AND lower(btrim(coalesce(a.role,''))) IN ('admin','super_admin','manager','inventory_head')
 ) THEN RAISE EXCEPTION 'MRP_QUEUE_ACCESS_DENIED' USING ERRCODE='42501'; END IF;

 IF p_expected_revision IS NOT NULL OR p_queue IS NOT NULL THEN
   IF p_expected_revision IS NULL OR p_expected_revision<0 OR p_queue IS NULL
      OR jsonb_typeof(p_queue) IS DISTINCT FROM 'array' OR octet_length(p_queue::text)>524288
   THEN RAISE EXCEPTION 'MRP_QUEUE_INVALID'; END IF;
   IF jsonb_array_length(p_queue)>500 OR EXISTS (
     SELECT 1 FROM jsonb_array_elements(p_queue) x
     WHERE jsonb_typeof(x)<>'object'
       OR length(coalesce(x->>'name',''))>300 OR length(coalesce(x->>'barcode',''))>128
       OR coalesce(x->>'queueId','') !~ '^[1-9][0-9]{0,14}$'
       OR coalesce(x->>'quantity','') !~ '^[1-9][0-9]{0,3}$'
       OR coalesce(x->>'productId','') !~ '^[1-9][0-9]{0,17}$'
       OR (x-ARRAY['queueId','productId','name','barcode','packSize','mrp','salePrice','quantity',
                   'manualOverrides','positionXmm','positionYmm']::text[])<>'{}'::jsonb
   ) THEN RAISE EXCEPTION 'MRP_QUEUE_INVALID'; END IF;
   IF EXISTS (
     SELECT 1 FROM jsonb_array_elements(p_queue) x
     LEFT JOIN public.products p ON p.id=(x->>'productId')::bigint AND p.tenant_id=p_tenant_id AND p.company_code=p_company_code
     WHERE p.id IS NULL
   ) OR EXISTS (
     SELECT 1 FROM jsonb_array_elements(p_queue) x GROUP BY x->>'queueId' HAVING count(*)>1
   ) OR EXISTS (
     SELECT 1 FROM jsonb_array_elements(p_queue) x GROUP BY x->>'productId' HAVING count(*)>1
   ) THEN RAISE EXCEPTION 'MRP_QUEUE_INVALID_ITEM'; END IF;

   -- Compare-and-swap on the store row. An empty queue is a new revision,
   -- never row deletion: a stale device cannot recreate a cleared queue.
   IF p_expected_revision=0 THEN
     INSERT INTO public.mrp_strip_shared_queue(tenant_id,company_code,revision,queue)
     VALUES(p_tenant_id,p_company_code,1,p_queue)
     ON CONFLICT(tenant_id,company_code) DO NOTHING RETURNING * INTO result;
   ELSE
     UPDATE public.mrp_strip_shared_queue SET queue=p_queue,revision=revision+1,updated_at=now()
     WHERE tenant_id=p_tenant_id AND company_code=p_company_code AND revision=p_expected_revision RETURNING * INTO result;
   END IF;
   conflict:=NOT FOUND;
   IF NOT conflict THEN
      RETURN jsonb_build_object('queue',result.queue,'revision',result.revision,'conflict',false);
   END IF;
 END IF;
 SELECT * INTO result FROM public.mrp_strip_shared_queue
 WHERE tenant_id=p_tenant_id AND company_code=p_company_code;
 RETURN jsonb_build_object('queue',coalesce(result.queue,'[]'::jsonb),
   'revision',coalesce(result.revision,0),'conflict',conflict);
END $$;
REVOKE ALL ON FUNCTION public.mrp_strip_queue_exchange(bigint,text,bigint,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.mrp_strip_queue_exchange(bigint,text,bigint,jsonb) TO authenticated;
COMMIT;

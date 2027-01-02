-- Review only. Do not run under AppHost's current migration release hold.
-- SECURITY INVOKER: the existing Studio RPC authorizes both operations and checks
-- the original draft sequence/revision. Returning an error rolls back both steps.
BEGIN;
CREATE FUNCTION public.studio_publish_selected(
  p_tenant bigint, p_company text, p_revision integer, p_seq bigint,
  p_selected_config jsonb, p_remaining_draft jsonb
) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = ''
AS $function$
DECLARE
  published jsonb;
  final_workspace jsonb;
BEGIN
  IF jsonb_typeof(p_selected_config) IS DISTINCT FROM 'object' OR
     jsonb_typeof(p_remaining_draft) IS DISTINCT FROM 'object' OR
     p_selected_config = p_remaining_draft THEN
    RAISE EXCEPTION 'Selected changes and remaining draft are required' USING ERRCODE = '22023';
  END IF;
  published := public.studio_workspace(p_tenant,p_company,'publish',p_revision,p_seq,p_selected_config);
  IF published->'live' IS NULL OR (published->'live'->>'revision') IS NULL OR (published->>'seq') IS NULL THEN
    RAISE EXCEPTION 'Studio publish did not return a revision and draft sequence' USING ERRCODE = '22023';
  END IF;
  final_workspace := public.studio_workspace(
    p_tenant,p_company,'draft',(published->'live'->>'revision')::integer,
    (published->>'seq')::bigint,p_remaining_draft
  );
  IF jsonb_typeof(final_workspace->'draft') IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Remaining Studio draft was not saved' USING ERRCODE = '22023';
  END IF;
  RETURN final_workspace;
END
$function$;
REVOKE ALL ON FUNCTION public.studio_publish_selected(bigint,text,integer,bigint,jsonb,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.studio_publish_selected(bigint,text,integer,bigint,jsonb,jsonb) TO authenticated;
COMMIT;

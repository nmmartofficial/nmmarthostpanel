-- Review SQL only. Requires the coordinated AppHost release; do not deploy via db push.
BEGIN;
DO $release$
DECLARE
  definition text;
  old_rule text := $rule$or card-array['size','color','corner','imageFit'] <> '{}'::jsonb$rule$;
  new_rule text := $rule$or (CASE WHEN k='product' THEN card-'pngMode' ELSE card END)
            -array['size','color','corner','imageFit'] <> '{}'::jsonb
       or (k='product' AND card ? 'pngMode'
           AND jsonb_typeof(card->'pngMode') IS DISTINCT FROM 'boolean')$rule$;
  expected regprocedure := to_regprocedure('public.valid_studio_design(jsonb)');
BEGIN
  IF expected IS NULL THEN RAISE EXCEPTION 'Studio design validator missing'; END IF;
  definition := pg_get_functiondef(expected);
  IF position(new_rule in definition)>0 THEN RETURN; END IF;
  IF position('websiteCards' in definition)=0 OR
     (length(definition)-length(replace(definition,old_rule,'')))<>length(old_rule)
  THEN RAISE EXCEPTION 'Unexpected Studio design validator; review before migration'; END IF;
  EXECUTE replace(definition,old_rule,new_rule);
END
$release$;
COMMIT;

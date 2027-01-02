-- Incremental App Studio configuration support. No existing settings are changed.
BEGIN;
SET LOCAL lock_timeout='3s';

CREATE FUNCTION public.valid_studio_home_style(s jsonb) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
DECLARE k text; v jsonb; t text;
BEGIN
  IF jsonb_typeof(s) IS DISTINCT FROM 'object' OR
    s-array['color','text','image','fit','position','shade','buttonColor','buttonText','buttonShape','showLabel'] <> '{}'::jsonb
    THEN RETURN false; END IF;
  FOR k,v IN SELECT key,value FROM jsonb_each(s) LOOP
    t:=v#>>'{}';
    IF k IN ('color','text','buttonColor','buttonText') THEN
      IF jsonb_typeof(v) IS DISTINCT FROM 'string' OR (t<>'' AND t !~ '^#[0-9a-fA-F]{6}$') THEN RETURN false; END IF;
    ELSIF k='image' THEN
      IF jsonb_typeof(v) IS DISTINCT FROM 'string' OR length(t)>1024 OR
        (t<>'' AND (t !~ '^https://[a-zA-Z0-9.-]+(/[^[:space:]]*)?$' OR strpos(t,chr(92))>0)) THEN RETURN false; END IF;
    ELSIF k='fit' THEN
      IF jsonb_typeof(v) IS DISTINCT FROM 'string' OR t NOT IN ('cover','contain') THEN RETURN false; END IF;
    ELSIF k='position' THEN
      IF jsonb_typeof(v) IS DISTINCT FROM 'string' OR t NOT IN ('center','top','bottom','left','right') THEN RETURN false; END IF;
    ELSIF k='shade' THEN
      IF jsonb_typeof(v) IS DISTINCT FROM 'number' OR t !~ '^(0|[1-9][0-9]?)$' OR t::integer>80 THEN RETURN false; END IF;
    ELSIF k='buttonShape' THEN
      IF jsonb_typeof(v) IS DISTINCT FROM 'string' OR t NOT IN ('pill','rounded','square') THEN RETURN false; END IF;
    ELSIF k='showLabel' AND jsonb_typeof(v) IS DISTINCT FROM 'boolean' THEN RETURN false;
    END IF;
  END LOOP;
  RETURN true;
EXCEPTION WHEN data_exception THEN RETURN false;
END $$;

CREATE FUNCTION public.valid_studio_home_appearance(a jsonb) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
DECLARE k text; id text; v jsonb; item jsonb;
BEGIN
  IF jsonb_typeof(a) IS DISTINCT FROM 'object' OR octet_length(a::text)>20000
    OR a-array['version','base','sections','items']<>'{}'::jsonb
    OR a->'version' IS DISTINCT FROM '1'::jsonb THEN RETURN false; END IF;
  IF a ? 'base' AND NOT public.valid_studio_home_style(a->'base') THEN RETURN false; END IF;
  IF a ? 'sections' THEN
    IF jsonb_typeof(a->'sections') IS DISTINCT FROM 'object' THEN RETURN false; END IF;
    FOR k,v IN SELECT key,value FROM jsonb_each(a->'sections') LOOP
      IF k NOT IN ('header','home','hero','promo','categories','brands','subcategories','deals','bestsellers',
        'new','budget','recommended','recent','all','combo','footer','announcement') OR NOT public.valid_studio_home_style(v)
        THEN RETURN false; END IF;
    END LOOP;
  END IF;
  IF a ? 'items' THEN
    IF jsonb_typeof(a->'items') IS DISTINCT FROM 'object' THEN RETURN false; END IF;
    FOR k,v IN SELECT key,value FROM jsonb_each(a->'items') LOOP
      IF k NOT IN ('categories','brands','subcategories') OR jsonb_typeof(v) IS DISTINCT FROM 'object'
        OR (SELECT count(*) FROM jsonb_object_keys(v))>40 THEN RETURN false; END IF;
      FOR id,item IN SELECT key,value FROM jsonb_each(v) LOOP
        IF id !~ '^[1-9][0-9]{0,14}$' OR NOT public.valid_studio_home_style(item) THEN RETURN false; END IF;
      END LOOP;
    END LOOP;
  END IF;
  RETURN true;
EXCEPTION WHEN data_exception THEN RETURN false;
END $$;

-- Extend the existing validator while preserving all of its previous checks.
DO $patch$
DECLARE ddl text; anchor text:=$a$begin
 if d ? 'launcherIcon' then$a$;
BEGIN
  SELECT replace(pg_get_functiondef('public.valid_studio_design(jsonb)'::regprocedure),chr(13),'') INTO ddl;
  IF md5(ddl)<>'2ae319412992f3be59f83fa4af4a3445'
    OR (length(ddl)-length(replace(ddl,anchor,'')))<>length(anchor) THEN
    RAISE EXCEPTION 'STUDIO_DESIGN_BASELINE_CHANGED';
  END IF;
  ddl:=replace(ddl,anchor,$b$begin
 if d ? 'homeAppearance' then
   if not public.valid_studio_home_appearance(d->'homeAppearance') then return false; end if;
   d:=d-'homeAppearance';
 end if;
 if d ? 'launcherIcon' then$b$);
  EXECUTE ddl;
END $patch$;
REVOKE ALL ON FUNCTION public.valid_studio_home_style(jsonb),public.valid_studio_home_appearance(jsonb) FROM public,anon,authenticated;
-- The existing CHECK invokes the validator as the writing role.
GRANT EXECUTE ON FUNCTION public.valid_studio_home_style(jsonb),public.valid_studio_home_appearance(jsonb) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;

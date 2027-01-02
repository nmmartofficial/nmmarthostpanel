-- Extend the existing Studio validators without altering any saved settings.
do $migration$
declare definition text; anchor text:=E'\nBEGIN\n';
begin
  select pg_get_functiondef('public.valid_studio_home_appearance(jsonb)'::regprocedure) into definition;
  definition:=replace(definition,chr(13),'');
  if position('categoryRows' in definition)=0 then
    if position(anchor in definition)=0 then raise exception 'Unexpected home appearance validator'; end if;
    definition:=replace(definition,anchor,$insert$
BEGIN
  IF jsonb_typeof(a) IS DISTINCT FROM 'object' OR octet_length(a::text)>20000 THEN RETURN false; END IF;
  DECLARE_ROW_PLACEHOLDER
$insert$);
    definition:=replace(definition,'DECLARE_ROW_PLACEHOLDER',$insert$
  IF a ? 'categoryRows' THEN
    IF jsonb_typeof(a->'categoryRows') IS DISTINCT FROM 'array' THEN RETURN false; END IF;
    IF jsonb_array_length(a->'categoryRows')>13 OR EXISTS (
      SELECT 1 FROM jsonb_array_elements(a->'categoryRows') x
      WHERE x <> 'null'::jsonb AND (jsonb_typeof(x) IS DISTINCT FROM 'string' OR (x#>>'{}') !~ '^#[0-9a-fA-F]{6}$')
    ) THEN RETURN false; END IF;
    a:=a-'categoryRows';
  END IF;
  IF a ? 'brandRows' THEN
    IF jsonb_typeof(a->'brandRows') IS DISTINCT FROM 'array' THEN RETURN false; END IF;
    IF jsonb_array_length(a->'brandRows')>13 OR EXISTS (
      SELECT 1 FROM jsonb_array_elements(a->'brandRows') x
      WHERE x <> 'null'::jsonb AND (jsonb_typeof(x) IS DISTINCT FROM 'string' OR (x#>>'{}') !~ '^#[0-9a-fA-F]{6}$')
    ) THEN RETURN false; END IF;
    a:=a-'brandRows';
  END IF;
$insert$);
    execute definition;
  end if;
  select pg_get_functiondef('public.valid_studio_home_style(jsonb)'::regprocedure) into definition;
  definition:=replace(definition,chr(13),'');
  if position('''spacing''' in definition)=0 then
    if position(anchor in definition)=0 then raise exception 'Unexpected home style validator'; end if;
    definition:=replace(definition,anchor,$insert$
BEGIN
  IF jsonb_typeof(s) IS DISTINCT FROM 'object' THEN RETURN false; END IF;
  IF s ? 'title' THEN
    IF jsonb_typeof(s->'title') IS DISTINCT FROM 'string' OR length(s->>'title')>60 THEN RETURN false; END IF;
    s:=s-'title';
  END IF;
  IF s ? 'spacing' THEN
    IF jsonb_typeof(s->'spacing') IS DISTINCT FROM 'string' OR s->>'spacing' NOT IN ('Compact','Regular','Spacious') THEN RETURN false; END IF;
    s:=s-'spacing';
  END IF;
$insert$);
    execute definition;
  end if;
end $migration$;

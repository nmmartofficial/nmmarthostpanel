-- Accept an optional build-time launcher artwork URL without changing existing settings.
do $migration$
declare definition text;
begin
  select pg_get_functiondef('public.valid_studio_design(jsonb)'::regprocedure) into definition;
  if definition like '%launcherLogo%' then return; end if;
  definition:=replace(definition,chr(13)||chr(10),chr(10));
  if definition !~* E'\nbegin\n' then
    raise exception 'Unexpected Studio validator; review before migration';
  end if;
  definition:=regexp_replace(definition,E'\nbegin\n',
    E'\nbegin\n if d ? ''launcherLogo'' then\n'
    || E'  if jsonb_typeof(d->''launcherLogo'') is distinct from ''string'' or length(d->>''launcherLogo'')>1024 or (d->>''launcherLogo''<>'''' and (d->>''launcherLogo'' !~ ''^https://[a-zA-Z0-9.-]+(/[^[:space:]]*)?$'' or strpos(d->>''launcherLogo'',chr(92))>0)) then return false; end if;\n'
    || E'  d:=d-''launcherLogo'';\n end if;\n','i');
  execute definition;
end $migration$;

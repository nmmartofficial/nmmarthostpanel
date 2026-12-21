begin;
create function public.studio_store_hours_defaults() returns jsonb language sql immutable set search_path='' as $$
 select '{"enabled":false,"weekly":{"mon":{"closed":true,"opens":"09:00","closes":"21:00"},"tue":{"closed":true,"opens":"09:00","closes":"21:00"},"wed":{"closed":true,"opens":"09:00","closes":"21:00"},"thu":{"closed":true,"opens":"09:00","closes":"21:00"},"fri":{"closed":true,"opens":"09:00","closes":"21:00"},"sat":{"closed":true,"opens":"09:00","closes":"21:00"},"sun":{"closed":true,"opens":"09:00","closes":"21:00"}},"holidays":[],"deliveryPause":{"enabled":false,"start":"","end":""},"notice":""}'::jsonb
$$;
create function public.studio_store_hours_date(v text) returns boolean language plpgsql immutable strict set search_path='' as $$
begin
 if v !~ '^[1-9][0-9]{3}-[0-9]{2}-[0-9]{2}$' then return false; end if;
 return to_char(v::date,'YYYY-MM-DD')=v;
exception when datetime_field_overflow or invalid_datetime_format then return false;
end $$;
create function public.valid_studio_store_hours(v jsonb) returns boolean language plpgsql immutable set search_path='' as $$
declare
 base jsonb:=public.studio_store_hours_defaults();
 day text; shift jsonb; holiday jsonb; pause jsonb; start_ist text; end_ist text; holiday_date text;
 seen text[]:='{}'::text[];
 clock_pattern constant text:='^([01][0-9]|2[0-3]):[0-5][0-9]$';
begin
 if not public.studio_engagement_shape(v,base)
 or not public.studio_engagement_shape(v->'weekly',base->'weekly')
 or not public.studio_engagement_shape(v->'deliveryPause',base->'deliveryPause')
 or char_length(v->>'notice')>240 or jsonb_array_length(v->'holidays')>30 then return false; end if;
 for day in select jsonb_object_keys(base->'weekly') loop
  shift:=v->'weekly'->day;
  if not public.studio_engagement_shape(shift,base->'weekly'->day)
   or shift->>'opens' !~ clock_pattern or shift->>'closes' !~ clock_pattern
   or (shift->>'closed'='false' and (shift->>'opens')::time>=(shift->>'closes')::time) then return false; end if;
 end loop;
 for holiday in select value from jsonb_array_elements(v->'holidays') loop
  if not public.studio_engagement_shape(holiday,'{"date":"","note":""}'::jsonb)
   or char_length(holiday->>'note')>120 then return false; end if;
  holiday_date:=holiday->>'date';
  if not public.studio_store_hours_date(holiday_date) or holiday_date=any(seen) then return false; end if;
  seen:=array_append(seen,holiday_date);
 end loop;
 pause:=v->'deliveryPause'; start_ist:=pause->>'start'; end_ist:=pause->>'end';
 if pause->>'enabled'='false' and start_ist='' and end_ist='' then return true; end if;
 if length(start_ist)<>16 or length(end_ist)<>16 or substr(start_ist,11,1)<>'T' or substr(end_ist,11,1)<>'T'
  or not public.studio_store_hours_date(substr(start_ist,1,10)) or not public.studio_store_hours_date(substr(end_ist,1,10))
  or substr(start_ist,12) !~ clock_pattern or substr(end_ist,12) !~ clock_pattern then return false; end if;
 return start_ist::timestamp<end_ist::timestamp;
end $$;
revoke all on function public.studio_store_hours_defaults(),public.studio_store_hours_date(text),public.valid_studio_store_hours(jsonb)
 from public,anon,authenticated,service_role;
alter table public.studio_settings add column store_hours jsonb not null default public.studio_store_hours_defaults()
 constraint studio_settings_valid_store_hours check(public.valid_studio_store_hours(store_hours));
create or replace function public.read_studio_config(p_tenant bigint,p_company text)
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('version',1,'revision',coalesce(s.revision,0),
 'brand',coalesce(s.brand,'#076B58'),'accent',coalesce(s.accent,'#FFD982'),
 'font',coalesce(s.font,'System'),'scale',coalesce(s.scale,100),'mode',coalesce(s.mode,'Light'),
 'brand_shape',coalesce(s.brand_shape,'Circle'),
 'category_shape',coalesce(s.category_shape,'Rounded'),
 'subcategory_shape',coalesce(s.subcategory_shape,'Rounded'),
 'home',coalesce(s.home,'{"title": "NM Mart", "search": true, "placeholder": "Search groceries", "cart": true, "location": false, "columns": 2, "card": "Border", "spacing": "Regular", "price": true, "button": "Add", "motion": "Static", "speed": 16, "position": "Above", "tone": "Accent", "popup": false, "headline": "Important update", "message": ""}'::jsonb),
 'tools',coalesce(s.tools,'{"campaign": false, "banner": "Weekend offers", "coupon": "", "cta": "Shop now", "delivery": true, "pickup": false, "fee": 0, "minimum": 0, "cod": true, "online": true, "checkout": true, "wishlist": true, "reviews": true, "maintenance": false, "message": "We will be back soon", "update": false, "build": 1, "updateText": "Please update the app"}'::jsonb),
 'engagement',public.studio_engagement_visible(coalesce(s.engagement,public.studio_engagement_defaults()),
 exists(select 1 from public.admin_users a where a.tenant_id=c.id and a.company_code=c.company_code
 and a.auth_user_id=auth.uid() and a.is_active and lower(a.status)='active' and lower(a.role) in ('admin','super_admin'))),
 'store_hours',coalesce(s.store_hours,public.studio_store_hours_defaults()),
 'shopping',coalesce(s.shopping,public.studio_shopping_defaults()),
 'design',coalesce(s.design,public.studio_design_defaults()),
 'festival_active',public.studio_window(coalesce(s.design,public.studio_design_defaults()),'fest'),
 'banner_active',public.studio_window(coalesce(s.design,public.studio_design_defaults()),'banner'),
 'enabled',coalesce(s.enabled,false),'notice',coalesce(s.notice,''))
 from public.companies c left join public.studio_settings s
 on s.tenant_id=c.id and s.company_code=c.company_code
 where c.id=p_tenant and c.company_code=p_company and c.is_active and lower(c.status)='active'
$$;
create or replace function public.studio_workspace(p_tenant bigint,p_company text,p_action text default 'read',
 p_revision int default null,p_seq bigint default null,p_config jsonb default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 live jsonb;
 history jsonb;
 d public.studio_drafts;
 c jsonb:=p_config;
begin
 if not exists(select from public.admin_users a join public.companies b
 on a.tenant_id=b.id and a.company_code=b.company_code
 where a.auth_user_id=auth.uid() and b.id=p_tenant and b.company_code=p_company
 and a.is_active and lower(a.status)='active' and b.is_active and lower(b.status)='active'
 and lower(a.role) in ('admin','super_admin')) then
 raise exception 'Access denied' using errcode='42501';
 end if;
 if p_action <> 'read' then
   insert into public.studio_drafts(tenant,company) values(p_tenant,p_company) on conflict do nothing;
 end if;
 select * into d from public.studio_drafts where tenant=p_tenant and company=p_company for update;
 live:=public.read_studio_config(p_tenant,p_company);
 if p_action <> 'read' then
   if p_revision is distinct from (live->>'revision')::int or p_seq is distinct from d.seq then
     raise exception 'Reload changes';
   end if;
   if p_action in ('publish','draft') then
     if c is null or octet_length(c::text)>48000 or not (c ?& array['tools','home','revision','version'])
        or c->>'version' is distinct from '1' then raise exception 'Invalid config' using errcode='22023'; end if;
     -- Validate a draft against the same constraints in a rolled back subtransaction.
     begin
       perform public.save_studio_home(p_tenant,p_company,p_revision,(c->>'enabled')::boolean,c->>'notice',
         c->>'brand',c->>'accent',c->>'font',(c->>'scale')::int,c->>'mode',c->>'brand_shape',
         c->>'category_shape',c->>'subcategory_shape',c->'home');
       update public.studio_settings set tools=c->'tools',engagement=coalesce(c->'engagement',engagement),shopping=coalesce(c->'shopping',shopping),store_hours=coalesce(c->'store_hours',d.config->'store_hours',store_hours),design=coalesce(c->'design',design) where tenant_id=p_tenant and company_code=p_company;
       c:=public.read_studio_config(p_tenant,p_company);
       if p_action='draft' then raise exception 'draft validated' using errcode='ZD001'; end if;
     exception when sqlstate 'ZD001' then
       c:=jsonb_set(c,'{revision}',to_jsonb(p_revision));
     end;
     if p_action='publish' then
       insert into public.studio_versions(tenant,company,rev,config)
       values(p_tenant,p_company,p_revision,live) on conflict do nothing;
       live:=c;
     end if;
   elsif p_action<>'discard' then raise exception 'Invalid action' using errcode='22023';
   end if;
   update public.studio_drafts set seq=seq+1,config=case when p_action='draft' then c end
   where tenant=p_tenant and company=p_company returning * into d;
 end if;
 select jsonb_agg(x order by rev desc) into history from
 (select rev,recorded,config from public.studio_versions where tenant=p_tenant and company=p_company order by rev desc limit 30) x;
 return jsonb_build_object('live',live,'draft',d.config,'seq',coalesce(d.seq,0),'history',coalesce(history,'[]'));
end $$;
commit;

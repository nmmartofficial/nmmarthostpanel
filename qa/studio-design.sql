begin;
create function public.studio_design_defaults() returns jsonb language sql immutable set search_path='' as $$
 select '{"festival":"Diwali","primary":"#842146","accent":"#FFD36E","festOn":false,"festStart":"","festEnd":"","nav":[{"route":"Home","label":"Home","icon":"Home","visible":true},{"route":"Categories","label":"Categories","icon":"Grid","visible":true},{"route":"Wishlist","label":"Wishlist","icon":"Heart","visible":true},{"route":"Cart","label":"Cart","icon":"Bag","visible":true}],"splash":false,"logo":"","background":"#076B58","animation":"Fade","duration":2,"bannerOn":false,"bannerStart":"","bannerEnd":"","ratio":"3:1","speed":5,"slides":[{"title":"Fresh finds","image":"","link":"/offers"}],"size":48,"border":1,"outline":"#CBD5E1","shadow":false,"gap":8,"columns":3}'::jsonb
$$;
create function public.valid_studio_design(d jsonb) returns boolean language plpgsql immutable set search_path='' as $$
declare
 base jsonb:=public.studio_design_defaults();
 item jsonb; k text; routes text[]:='{}'; start_at text; end_at text;
begin
 if jsonb_typeof(d)<>'object' or octet_length(d::text)>9500 or
   d-array(select jsonb_object_keys(base))<>'{}'::jsonb then return false; end if;
 for k in select jsonb_object_keys(base) loop
   if jsonb_typeof(d->k) is distinct from jsonb_typeof(base->k) then return false; end if;
 end loop;
 foreach k in array array['primary','accent','background','outline'] loop
   if d->>k !~ '^#[A-Fa-f0-9]{6}$' then return false; end if;
 end loop;
 foreach k in array array['fest','banner'] loop
   start_at:=d->>(k||'Start'); end_at:=d->>(k||'End');
   if start_at<>'' or end_at<>'' then
     if start_at !~ '^\d{4}-\d\d-\d\dT[0-2]\d:[0-5]\d$' or end_at !~ '^\d{4}-\d\d-\d\dT[0-2]\d:[0-5]\d$'
       or start_at::timestamp>=end_at::timestamp then return false; end if;
   end if;
 end loop;
 if jsonb_array_length(d->'nav')<>4 or jsonb_array_length(d->'slides') not between 1 and 5 then return false; end if;
 for item in select value from jsonb_array_elements(d->'nav') loop
   if jsonb_typeof(item)<>'object' or not(item ?& array['route','label','icon','visible'])
   or item-array['route','label','icon','visible']<>'{}'::jsonb
   or jsonb_typeof(item->'label')<>'string' or length(btrim(item->>'label')) not between 1 and 16
   or jsonb_typeof(item->'visible')<>'boolean' or coalesce(item->>'icon','') not in ('Home','Grid','Heart','Bag','Star','Cart','User','Tag')
   or coalesce(item->>'route','') not in ('Home','Categories','Wishlist','Cart') or item->>'route'=any(routes)
   or (item->>'route'='Home' and item->>'visible'='false') then return false; end if;
   routes:=array_append(routes,item->>'route');
 end loop;
 for item in select value from jsonb_array_elements(d->'slides') loop
   if jsonb_typeof(item)<>'object' or not(item ?& array['title','image','link']) or item-array['title','image','link']<>'{}'::jsonb
   or jsonb_typeof(item->'title')<>'string' or length(btrim(item->>'title')) not between 1 and 60
   or jsonb_typeof(item->'image')<>'string' or (item->>'image'<>'' and item->>'image' !~ '^https://[a-zA-Z0-9.-]+(/[^[:space:]]*)?$')
   or jsonb_typeof(item->'link')<>'string' or item->>'link' !~ '^(/[a-zA-Z0-9_?=&/-]*|https://[a-zA-Z0-9.-]+(/[^[:space:]]*)?)$'
   or item->>'link' like '//%' or length(item->>'link')>300 or length(item->>'image')>1024 then return false; end if;
 end loop;
 return d->>'festival' in ('Diwali','Holi','Independence Day','Custom')
 and (d->>'logo'='' or d->>'logo' ~ '^https://[a-zA-Z0-9.-]+(/[^[:space:]]*)?$') and length(d->>'logo')<=1024
 and d->>'animation' in ('Fade','Zoom','None') and d->>'duration' in ('1','2','3','4')
 and d->>'ratio' in ('3:1','2:1','16:9') and d->>'speed' in ('3','5','8','10')
 and d->>'size' in ('36','48','60','72') and d->>'gap' in ('0','4','8','12')
 and d->>'border' in ('0','1','2','3') and d->>'columns' in ('2','3','4','5','6');
exception when data_exception then return false;
end $$;
alter table public.studio_settings add column design jsonb not null default public.studio_design_defaults()
 check(public.valid_studio_design(design));

create function public.studio_window(d jsonb,k text) returns boolean language sql stable set search_path='' as $$
 select (d->>(k||'On'))::boolean and case when d->>(k||'Start')='' then true else
 (now() at time zone 'Asia/Kolkata') >= (d->>(k||'Start'))::timestamp and
 (now() at time zone 'Asia/Kolkata') < (d->>(k||'End'))::timestamp end
$$;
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
     if c is null or octet_length(c::text)>24000 or not (c ?& array['tools','home','revision','version'])
        or c->>'version' is distinct from '1' then raise exception 'Invalid config' using errcode='22023'; end if;
     -- Validate a draft against the same constraints in a rolled back subtransaction.
     begin
       perform public.save_studio_home(p_tenant,p_company,p_revision,(c->>'enabled')::boolean,c->>'notice',
         c->>'brand',c->>'accent',c->>'font',(c->>'scale')::int,c->>'mode',c->>'brand_shape',
         c->>'category_shape',c->>'subcategory_shape',c->'home');
       update public.studio_settings set tools=c->'tools',design=coalesce(c->'design',design) where tenant_id=p_tenant and company_code=p_company;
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

begin;
create function public.studio_engagement_defaults() returns jsonb language sql immutable set search_path='' as $$
 select '{"flash":{"enabled":false,"title":"Flash sale","start":"","end":"","offerId":""},"floating":{"enabled":false,"action":"WhatsApp","target":"","label":"Contact us","corner":"bottom-right","color":"#076B58","size":48,"page":"All"},"text":{"en":{"homeTitle":"","search":"","add":"","checkout":"","emptyCart":""},"hi":{"homeTitle":"","search":"","add":"","checkout":"","emptyCart":""}},"pages":[]}'::jsonb
$$;
create function public.studio_engagement_shape(v jsonb,b jsonb) returns boolean language plpgsql immutable set search_path='' as $$
declare k text;
begin
 if jsonb_typeof(v) is distinct from 'object' or v-array(select jsonb_object_keys(b))<>'{}'::jsonb then return false; end if;
 for k in select jsonb_object_keys(b) loop
  if jsonb_typeof(v->k) is distinct from jsonb_typeof(b->k) then return false; end if;
 end loop;
 return true;
end $$;
create function public.studio_engagement_link(v text,p_image boolean default false) returns boolean language sql immutable set search_path='' as $$
 select v ~* '^https://[a-z0-9.-]+(:[0-9]+)?([/?#][^[:space:]\\]*)?$'
  or (not p_image and v ~ '^/[A-Za-z0-9_-]+(/[A-Za-z0-9_-]+)*$')
$$;
create function public.valid_studio_engagement(e jsonb) returns boolean language plpgsql immutable set search_path='' as $$
declare
 base jsonb:=public.studio_engagement_defaults(); f jsonb; c jsonb; p jsonb; b jsonb; l text; k text; typ text;
 p_on boolean; f_on boolean; c_on boolean; slugs text[]:=array[]::text[]; slug text; start_txt text; end_txt text;
begin
 if not public.studio_engagement_shape(e,base) or not public.studio_engagement_shape(e->'flash',base->'flash')
   or not public.studio_engagement_shape(e->'floating',base->'floating') or not public.studio_engagement_shape(e->'text',base->'text') then return false; end if;
 f:=e->'flash'; c:=e->'floating'; f_on:=(f->>'enabled')::boolean; c_on:=(c->>'enabled')::boolean;
 start_txt:=f->>'start'; end_txt:=f->>'end';
 if length(f->>'title')>72 or (f->>'offerId'<>'' and f->>'offerId' !~ '^[1-9][0-9]{0,17}$') then return false; end if;
 if f_on and (btrim(f->>'title')='' or f->>'offerId'='' or start_txt='' or end_txt='') then return false; end if;
 if start_txt<>'' or end_txt<>'' then
  if start_txt !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}$'
   or end_txt !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}$' then return false; end if;
  if start_txt::timestamp>=end_txt::timestamp
   or to_char(start_txt::timestamp,'YYYY-MM-DD"T"HH24:MI')<>start_txt
   or to_char(end_txt::timestamp,'YYYY-MM-DD"T"HH24:MI')<>end_txt then return false; end if;
 end if;
 if length(c->>'target')>250 or length(c->>'label')>36 or c->>'color' !~ '^#[A-Fa-f0-9]{6}$'
   or c->>'corner' not in ('top-left','top-right','bottom-left','bottom-right')
   or c->>'size' not in ('40','48','56') or c->>'page' not in ('All','Home','Catalog','Custom pages')
   or c->>'action' not in ('WhatsApp','Call','Customer Support') then return false; end if;
 if c_on and (btrim(c->>'label')='' or (case when c->>'action'='Customer Support'
   then not public.studio_engagement_link(c->>'target') else c->>'target' !~ '^\+[1-9][0-9]{7,14}$' end)) then return false; end if;
 foreach l in array array['en','hi'] loop
  if not public.studio_engagement_shape(e->'text'->l,base->'text'->l) then return false; end if;
  for k in select jsonb_object_keys(base->'text'->l) loop
   if length(e->'text'->l->>k)>90 then return false; end if;
  end loop;
 end loop;
 if jsonb_array_length(e->'pages')>5 then return false; end if;
 for p in select value from jsonb_array_elements(e->'pages') loop
  if not public.studio_engagement_shape(p,'{"enabled":false,"title":"","slug":"","blocks":[]}') then return false; end if;
  slug:=p->>'slug'; p_on:=(p->>'enabled')::boolean;
  if length(p->>'title')>90 or length(slug)>60 or jsonb_array_length(p->'blocks')>6 then return false; end if;
  if slug<>'' then
   if slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or slug=any(slugs) then return false; end if;
   slugs:=array_append(slugs,slug);
  end if;
  if p_on and (slug='' or btrim(p->>'title')='' or jsonb_array_length(p->'blocks')=0) then return false; end if;
  for b in select value from jsonb_array_elements(p->'blocks') loop
   if not public.studio_engagement_shape(b,'{"type":"","title":"","body":"","target":""}') then return false; end if;
   typ:=b->>'type';
   if typ not in ('Text','Image','Banner','Products','Button') or length(b->>'title')>90 or length(b->>'body')>600 or length(b->>'target')>250 then return false; end if;
   if b->>'target'<>'' and not (case typ when 'Image' then public.studio_engagement_link(b->>'target',true)
    when 'Banner' then public.studio_engagement_link(b->>'target',true) when 'Button' then public.studio_engagement_link(b->>'target')
    when 'Products' then b->>'target' ~ '^[1-9][0-9]{0,17}(,[1-9][0-9]{0,17}){0,11}$' else false end) then return false; end if;
   if p_on and ((typ='Text' and btrim(b->>'title')='' and btrim(b->>'body')='') or (typ<>'Text' and b->>'target'='')
    or (typ='Button' and btrim(b->>'title')='')) then return false; end if;
  end loop;
 end loop;
 return true;
exception when datetime_field_overflow or invalid_datetime_format then return false;
end $$;
create function public.studio_engagement_visible(e jsonb,p_admin boolean) returns jsonb language sql immutable set search_path='' as $$
 select case when p_admin then e else jsonb_set(e,'{pages}',coalesce(
  (select jsonb_agg(page order by n) from jsonb_array_elements(e->'pages') with ordinality as p(page,n) where page->>'enabled'='true'),
  '[]'::jsonb)) end
$$;
revoke all on function public.studio_engagement_defaults(), public.studio_engagement_shape(jsonb,jsonb),
 public.studio_engagement_link(text,boolean), public.valid_studio_engagement(jsonb), public.studio_engagement_visible(jsonb,boolean) from public;
alter table public.studio_settings add column engagement jsonb not null default public.studio_engagement_defaults()
 check(public.valid_studio_engagement(engagement));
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
       update public.studio_settings set tools=c->'tools',engagement=coalesce(c->'engagement',engagement),shopping=coalesce(c->'shopping',shopping),design=coalesce(c->'design',design) where tenant_id=p_tenant and company_code=p_company;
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

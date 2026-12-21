begin;
create function public.studio_shopping_defaults() returns jsonb language sql immutable set search_path='' as $$
 select '{"slider":true,"description":true,"rating":true,"buy":true,"add":true,"buyLabel":"Buy now","addLabel":"Add to cart","gallery":"Square","savings":true,"savingText":"You saved {amount}","progress":false,"threshold":499,"suggestions":true,"trending":true,"terms":"Milk, Apples, Rice","autocomplete":true,"history":false,"badges":true,"style":"Pill","best":true,"bestColor":"#075985","fresh":true,"freshColor":"#166534","trend":true,"trendColor":"#9333EA","limited":true,"limitedColor":"#B91C1C","limit":5,"position":"Last","grey":true,"notify":false,"notifyLabel":"Notify me","unavailable":"Out of stock"}'::jsonb
$$;
create function public.valid_studio_shopping(s jsonb) returns boolean language plpgsql immutable set search_path='' as $$
declare base jsonb:=public.studio_shopping_defaults(); k text;
begin
 if jsonb_typeof(s)<>'object' or s-array(select jsonb_object_keys(base))<>'{}'::jsonb then return false; end if;
 for k in select jsonb_object_keys(base) loop
   if jsonb_typeof(s->k) is distinct from jsonb_typeof(base->k) then return false; end if;
   if k like '%Color' and s->>k !~ '^#[a-fA-F0-9]{6}$' then return false; end if;
   if jsonb_typeof(s->k)='string' and length(s->>k) > (case when k='terms' then 250 when k='savingText' then 90 else 32 end) then return false; end if;
 end loop;
 return s->>'gallery' in ('Square','Wide') and s->>'style' in ('Pill','Rectangle','Outline')
 and s->>'position' in ('Keep','Last','Hide')
 and s->>'threshold' ~ '^[1-9][0-9]{0,6}$' and s->>'limit' ~ '^[1-9][0-9]{0,3}$'
 and (s->>'buy'='false' or btrim(s->>'buyLabel')<>'')
 and (s->>'add'='false' or btrim(s->>'addLabel')<>'')
 and (s->>'savings'='false' or btrim(s->>'savingText')<>'')
 and (s->>'trending'='false' or btrim(s->>'terms',', ')<>'')
 and (s->>'notify'='false' or btrim(s->>'notifyLabel')<>'')
 and btrim(s->>'unavailable')<>'';
end $$;
alter table public.studio_settings add column shopping jsonb not null default public.studio_shopping_defaults()
 check(public.valid_studio_shopping(shopping));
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
     if c is null or octet_length(c::text)>24000 or not (c ?& array['tools','home','revision','version'])
        or c->>'version' is distinct from '1' then raise exception 'Invalid config' using errcode='22023'; end if;
     -- Validate a draft against the same constraints in a rolled back subtransaction.
     begin
       perform public.save_studio_home(p_tenant,p_company,p_revision,(c->>'enabled')::boolean,c->>'notice',
         c->>'brand',c->>'accent',c->>'font',(c->>'scale')::int,c->>'mode',c->>'brand_shape',
         c->>'category_shape',c->>'subcategory_shape',c->'home');
       update public.studio_settings set tools=c->'tools',shopping=coalesce(c->'shopping',shopping),design=coalesce(c->'design',design) where tenant_id=p_tenant and company_code=p_company;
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

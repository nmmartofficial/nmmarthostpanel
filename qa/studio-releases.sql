begin;
alter table public.studio_settings add column tools jsonb not null default '{"campaign": false, "banner": "Weekend offers", "coupon": "", "cta": "Shop now", "delivery": true, "pickup": false, "fee": 0, "minimum": 0, "cod": true, "online": true, "checkout": true, "wishlist": true, "reviews": true, "maintenance": false, "message": "We will be back soon", "update": false, "build": 1, "updateText": "Please update the app"}'::jsonb
 check (jsonb_typeof(tools)='object' and tools ?& array['campaign','banner','coupon','cta','delivery','pickup','fee','minimum','cod','online','checkout','wishlist','reviews','maintenance','message','update','build','updateText'] and tools - array['campaign','banner','coupon','cta','delivery','pickup','fee','minimum','cod','online','checkout','wishlist','reviews','maintenance','message','update','build','updateText']='{}'::jsonb
 and jsonb_typeof(tools->'campaign')='boolean'
 and jsonb_typeof(tools->'banner')='string'
 and length(tools->>'banner')<=120
 and jsonb_typeof(tools->'coupon')='string'
 and length(tools->>'coupon')<=120
 and jsonb_typeof(tools->'cta')='string'
 and length(tools->>'cta')<=120
 and jsonb_typeof(tools->'delivery')='boolean'
 and jsonb_typeof(tools->'pickup')='boolean'
 and jsonb_typeof(tools->'fee')='number'
 and tools->>'fee' ~ '^[0-9]{1,8}$'
 and jsonb_typeof(tools->'minimum')='number'
 and tools->>'minimum' ~ '^[0-9]{1,8}$'
 and jsonb_typeof(tools->'cod')='boolean'
 and jsonb_typeof(tools->'online')='boolean'
 and jsonb_typeof(tools->'checkout')='boolean'
 and jsonb_typeof(tools->'wishlist')='boolean'
 and jsonb_typeof(tools->'reviews')='boolean'
 and jsonb_typeof(tools->'maintenance')='boolean'
 and jsonb_typeof(tools->'message')='string'
 and length(tools->>'message')<=120
 and jsonb_typeof(tools->'update')='boolean'
 and jsonb_typeof(tools->'build')='number'
 and tools->>'build' ~ '^[0-9]{1,8}$'
 and jsonb_typeof(tools->'updateText')='string'
 and length(tools->>'updateText')<=120
 and (tools->>'checkout'='false' or
 ((tools->>'delivery'='true' or tools->>'pickup'='true') and (tools->>'cod'='true' or tools->>'online'='true')))
 and (tools->>'campaign'='false' or (btrim(tools->>'banner')<>'' and btrim(tools->>'cta')<>''))
 and (tools->>'maintenance'='false' or btrim(tools->>'message')<>'')
 and (tools->>'update'='false' or (btrim(tools->>'updateText')<>'' and (tools->>'build')::int>0)));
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
 'enabled',coalesce(s.enabled,false),'notice',coalesce(s.notice,''))
 from public.companies c left join public.studio_settings s
 on s.tenant_id=c.id and s.company_code=c.company_code
 where c.id=p_tenant and c.company_code=p_company and c.is_active and lower(c.status)='active'
$$;

create table public.studio_versions(
 tenant bigint not null, company text not null, rev int not null,
 config jsonb not null, recorded timestamptz not null default now(),
 primary key(tenant,company,rev));
create table public.studio_drafts(
 tenant bigint not null, company text not null, seq bigint not null default 0,
 config jsonb, primary key(tenant,company));
alter table public.studio_versions enable row level security;
alter table public.studio_drafts enable row level security;
revoke all on public.studio_versions,public.studio_drafts from public,anon,authenticated;

create function public.studio_workspace(p_tenant bigint,p_company text,p_action text default 'read',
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
     if c is null or octet_length(c::text)>16000 or not (c ?& array['tools','home','revision','version'])
        or c->>'version' is distinct from '1' then raise exception 'Invalid config' using errcode='22023'; end if;
     -- Validate a draft against the same constraints in a rolled back subtransaction.
     begin
       perform public.save_studio_home(p_tenant,p_company,p_revision,(c->>'enabled')::boolean,c->>'notice',
         c->>'brand',c->>'accent',c->>'font',(c->>'scale')::int,c->>'mode',c->>'brand_shape',
         c->>'category_shape',c->>'subcategory_shape',c->'home');
       update public.studio_settings set tools=c->'tools' where tenant_id=p_tenant and company_code=p_company;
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
revoke all on function public.studio_workspace(bigint,text,text,int,bigint,jsonb) from public,anon,authenticated;
grant execute on function public.studio_workspace(bigint,text,text,int,bigint,jsonb) to authenticated;
commit;

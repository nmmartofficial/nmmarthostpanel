begin;
alter table public.studio_settings add column home jsonb not null default '{"title": "NM Mart", "search": true, "placeholder": "Search groceries", "cart": true, "location": false, "columns": 2, "card": "Border", "spacing": "Regular", "price": true, "button": "Add", "motion": "Static", "speed": 16, "position": "Above", "tone": "Accent", "popup": false, "headline": "Important update", "message": ""}'::jsonb
 check (jsonb_typeof(home)='object' and home ?& array['title','search','placeholder','cart','location','columns','card','spacing','price','button','motion','speed','position','tone','popup','headline','message']
 and home - array['title','search','placeholder','cart','location','columns','card','spacing','price','button','motion','speed','position','tone','popup','headline','message'] = '{}'::jsonb
 and jsonb_typeof(home->'title')='string'
 and jsonb_typeof(home->'search')='boolean'
 and jsonb_typeof(home->'placeholder')='string'
 and jsonb_typeof(home->'cart')='boolean'
 and jsonb_typeof(home->'location')='boolean'
 and jsonb_typeof(home->'columns')='number'
 and jsonb_typeof(home->'card')='string'
 and jsonb_typeof(home->'spacing')='string'
 and jsonb_typeof(home->'price')='boolean'
 and jsonb_typeof(home->'button')='string'
 and jsonb_typeof(home->'motion')='string'
 and jsonb_typeof(home->'speed')='number'
 and jsonb_typeof(home->'position')='string'
 and jsonb_typeof(home->'tone')='string'
 and jsonb_typeof(home->'popup')='boolean'
 and jsonb_typeof(home->'headline')='string'
 and jsonb_typeof(home->'message')='string'
 and home->>'columns' in ('1','2','3') and home->>'speed' in ('8','16','24')
 and home->>'card' in ('Border','Flat','Shadow') and home->>'spacing' in ('Regular','Compact')
 and home->>'motion' in ('Static','Scroll') and home->>'position' in ('Above','Below')
 and home->>'tone' in ('Accent','Emergency')
 and length(btrim(home->>'title')) between 1 and 40 and length(home->>'title')<=40
 and length(home->>'placeholder')<=50 and length(home->>'button')<=16
 and length(btrim(home->>'button'))>0 and length(home->>'headline')<=60
 and length(home->>'message')<=300
 and (home->>'popup'='false' or (btrim(home->>'message')<>'' and btrim(home->>'headline')<>'')));
create or replace function public.read_studio_config(p_tenant bigint,p_company text)
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('version',1,'revision',coalesce(s.revision,0),
 'brand',coalesce(s.brand,'#076B58'),'accent',coalesce(s.accent,'#FFD982'),
 'font',coalesce(s.font,'System'),'scale',coalesce(s.scale,100),'mode',coalesce(s.mode,'Light'),
 'brand_shape',coalesce(s.brand_shape,'Circle'),
 'category_shape',coalesce(s.category_shape,'Rounded'),
 'subcategory_shape',coalesce(s.subcategory_shape,'Rounded'),
 'home',coalesce(s.home,'{"title": "NM Mart", "search": true, "placeholder": "Search groceries", "cart": true, "location": false, "columns": 2, "card": "Border", "spacing": "Regular", "price": true, "button": "Add", "motion": "Static", "speed": 16, "position": "Above", "tone": "Accent", "popup": false, "headline": "Important update", "message": ""}'::jsonb),
 'enabled',coalesce(s.enabled,false),'notice',coalesce(s.notice,''))
 from public.companies c left join public.studio_settings s
 on s.tenant_id=c.id and s.company_code=c.company_code
 where c.id=p_tenant and c.company_code=p_company and c.is_active and lower(c.status)='active'
$$;

create function public.save_studio_home(
 p_tenant bigint,p_company text,p_revision integer,p_enabled boolean,p_notice text,
 p_brand text,p_accent text,p_font text,p_scale integer,p_mode text,
 p_brand_shape text,p_category_shape text,p_subcategory_shape text,p_home jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 perform public.save_studio_appearance(p_tenant,p_company,p_revision,p_enabled,p_notice,
   p_brand,p_accent,p_font,p_scale,p_mode,p_brand_shape,p_category_shape,p_subcategory_shape);
 update public.studio_settings set home=p_home
 where tenant_id=p_tenant and company_code=p_company;
 if not found then raise exception 'Store unavailable'; end if;
 return public.read_studio_config(p_tenant,p_company);
end $$;
revoke all on function public.save_studio_home(bigint,text,integer,boolean,text,text,text,text,integer,text,text,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.save_studio_home(bigint,text,integer,boolean,text,text,text,text,integer,text,text,text,text,jsonb) to authenticated;
commit;

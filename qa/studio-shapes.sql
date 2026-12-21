begin;
alter table public.studio_settings
 add column brand_shape text not null default 'Circle' check (brand_shape in ('Circle','Rounded','Square')),
 add column category_shape text not null default 'Rounded' check (category_shape in ('Circle','Rounded','Square')),
 add column subcategory_shape text not null default 'Rounded' check (subcategory_shape in ('Circle','Rounded','Square'));

create or replace function public.read_studio_config(p_tenant bigint,p_company text)
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('version',1,'revision',coalesce(s.revision,0),
 'brand',coalesce(s.brand,'#076B58'),'accent',coalesce(s.accent,'#FFD982'),
 'font',coalesce(s.font,'System'),'scale',coalesce(s.scale,100),'mode',coalesce(s.mode,'Light'),
 'brand_shape',coalesce(s.brand_shape,'Circle'),
 'category_shape',coalesce(s.category_shape,'Rounded'),
 'subcategory_shape',coalesce(s.subcategory_shape,'Rounded'),
 'enabled',coalesce(s.enabled,false),'notice',coalesce(s.notice,''))
 from public.companies c left join public.studio_settings s
 on s.tenant_id=c.id and s.company_code=c.company_code
 where c.id=p_tenant and c.company_code=p_company and c.is_active and lower(c.status)='active'
$$;

-- The existing save checks identity and revision, and locks the row until commit.
create function public.save_studio_appearance(
 p_tenant bigint,p_company text,p_revision integer,p_enabled boolean,p_notice text,
 p_brand text,p_accent text,p_font text,p_scale integer,p_mode text,
 p_brand_shape text,p_category_shape text,p_subcategory_shape text)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 perform public.save_studio_config(p_tenant,p_company,p_revision,p_enabled,p_notice,
   p_brand,p_accent,p_font,p_scale,p_mode);
 update public.studio_settings set brand_shape=p_brand_shape,
   category_shape=p_category_shape,subcategory_shape=p_subcategory_shape
 where tenant_id=p_tenant and company_code=p_company;
 if not found then raise exception 'Store unavailable'; end if;
 return public.read_studio_config(p_tenant,p_company);
end $$;
revoke all on function public.save_studio_appearance(bigint,text,integer,boolean,text,text,text,text,integer,text,text,text,text) from public,anon,authenticated;
grant execute on function public.save_studio_appearance(bigint,text,integer,boolean,text,text,text,text,integer,text,text,text,text) to authenticated;
commit;

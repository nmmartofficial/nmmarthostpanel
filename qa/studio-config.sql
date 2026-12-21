begin;
create table public.studio_settings (
 tenant_id bigint primary key references public.companies(id),
 company_code text not null,
 revision integer not null check(revision>0),
 enabled boolean not null,
 notice text not null check(length(notice)<=160 and (not enabled or btrim(notice)<>''))
);
alter table public.studio_settings enable row level security;
revoke all on public.studio_settings from public,anon,authenticated;

create function public.read_studio_config(p_tenant bigint,p_company text)
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('version',1,'revision',coalesce(s.revision,0),
 'enabled',coalesce(s.enabled,false),'notice',coalesce(s.notice,''))
 from public.companies c left join public.studio_settings s
 on s.tenant_id=c.id and s.company_code=c.company_code
 where c.id=p_tenant and c.company_code=p_company and c.is_active and lower(c.status)='active'
$$;

create function public.save_studio_config(p_tenant bigint,p_company text,p_revision integer,p_enabled boolean,p_notice text)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if not exists(select from public.admin_users a join public.companies c
 on a.tenant_id=c.id and a.company_code=c.company_code
 where a.auth_user_id=auth.uid() and c.id=p_tenant and c.company_code=p_company
 and a.is_active and lower(a.status)='active' and c.is_active and lower(c.status)='active'
 and lower(a.role) in ('admin','super_admin')) then
 raise exception 'Access denied' using errcode='42501';
 end if;
 if p_revision=0 then
 insert into public.studio_settings values(p_tenant,p_company,1,p_enabled,btrim(p_notice))
 on conflict do nothing;
 else
 update public.studio_settings set revision=revision+1,enabled=p_enabled,notice=btrim(p_notice)
 where tenant_id=p_tenant and company_code=p_company and revision=p_revision;
 end if;
 if not found then raise exception 'Reload before saving' using errcode='P0001'; end if;
 return public.read_studio_config(p_tenant,p_company);
end $$;
revoke all on function public.read_studio_config(bigint,text),public.save_studio_config(bigint,text,integer,boolean,text) from public,anon,authenticated;
grant execute on function public.read_studio_config(bigint,text) to anon,authenticated;
grant execute on function public.save_studio_config(bigint,text,integer,boolean,text) to authenticated;
commit;

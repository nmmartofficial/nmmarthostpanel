begin;

create table public.studio_notification_campaigns (
 id uuid primary key,
 tenant_id bigint not null,
 company_code text not null,
 created_by uuid not null,
 title text not null check (char_length(btrim(title)) between 1 and 120),
 body text not null check (char_length(btrim(body)) between 1 and 1000),
 route text not null check (route in ('/','/offers','/products','/products?collection=offers') or route ~ '^/(product/[1-9][0-9]{0,19}|categories(/[a-zA-Z0-9_-]{1,80})?)$'),
 image_url text check (image_url is null or (char_length(image_url) <= 500 and image_url ~ '^https://[A-Za-z0-9][A-Za-z0-9.-]+/[^[:space:]]+$')),
 audience text not null check (audience in ('all','selected')),
 recipients uuid[] not null default '{}',
 created_at timestamptz not null default now(),
 scheduled_at timestamptz not null,
 claimed_at timestamptz,
 finished_at timestamptz,
 status text not null default 'queued' check (status in ('queued','sending','completed','partial','failed','cancelled','review')),
 target_count integer not null default 0,
 sent_count integer not null default 0,
 failed_count integer not null default 0,
 check ((audience='all' and cardinality(recipients)=0) or (audience='selected' and cardinality(recipients) between 1 and 100))
);
create index studio_notification_due on public.studio_notification_campaigns(scheduled_at) where status='queued';
create index studio_notification_recent on public.studio_notification_campaigns(tenant_id,company_code,created_at desc);
alter table public.studio_notification_campaigns enable row level security;
revoke all on public.studio_notification_campaigns from public,anon,authenticated;
grant select,update on public.studio_notification_campaigns to service_role;

create table public.studio_promotional_consent (
 tenant_id bigint not null,
 company_code text not null,
 auth_user_id uuid not null references auth.users(id) on delete cascade,
 enabled boolean not null,
 updated_at timestamptz not null default now(),
 primary key (tenant_id,company_code,auth_user_id)
);
alter table public.studio_promotional_consent enable row level security;
revoke all on public.studio_promotional_consent from public,anon,authenticated;

-- A null input reads the caller's preference. Absent rows are opted out.
create function public.studio_promotional_preference(p_tenant bigint,p_company text,p_enabled boolean default null)
returns boolean language plpgsql security definer set search_path='' as $$
declare caller uuid:=auth.uid();
begin
 if caller is null or not exists(
  select from public.customer_auth_links l join public.companies c on c.id=l.tenant_id and c.company_code=l.company_code
  where l.tenant_id=p_tenant and l.company_code=p_company and l.auth_user_id=caller and c.is_active and lower(c.status)='active'
 ) then raise exception 'Access denied' using errcode='42501'; end if;
 if p_enabled is not null then
  insert into public.studio_promotional_consent(tenant_id,company_code,auth_user_id,enabled)
  values(p_tenant,p_company,caller,p_enabled)
  on conflict(tenant_id,company_code,auth_user_id) do update set enabled=excluded.enabled,updated_at=now();
 end if;
 return coalesce((select enabled from public.studio_promotional_consent
  where tenant_id=p_tenant and company_code=p_company and auth_user_id=caller),false);
end $$;
revoke all on function public.studio_promotional_preference(bigint,text,boolean) from public,anon,authenticated;
grant execute on function public.studio_promotional_preference(bigint,text,boolean) to authenticated;

create function public.studio_notification_admin(p_tenant bigint,p_company text,p_user uuid)
returns boolean language sql stable set search_path='' as $$
 select exists(select from public.admin_users a join public.companies c on c.id=a.tenant_id and c.company_code=a.company_code
 where a.tenant_id=p_tenant and a.company_code=p_company and a.auth_user_id=p_user and a.is_active and c.is_active
 and lower(a.status)='active' and lower(c.status)='active' and lower(a.role) in ('admin','super_admin'))
$$;
revoke all on function public.studio_notification_admin(bigint,text,uuid) from public,anon,authenticated;

create function public.studio_notification_center(p_tenant bigint,p_company text,p_action text,
 p_id uuid default null,p_title text default null,p_body text default null,p_route text default null,
 p_image text default null,p_scheduled_at timestamptz default null,p_recipients uuid[] default '{}',p_search text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if not public.studio_notification_admin(p_tenant,p_company,auth.uid()) then
  raise exception 'Access denied' using errcode='42501';
 end if;
 if p_action='recipients' then
  if char_length(btrim(coalesce(p_search,''))) not between 3 and 100 then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(r) from (
   select distinct u.id,u.email from public.customer_auth_links l join auth.users u on l.auth_user_id=u.id
   where l.tenant_id=p_tenant and l.company_code=p_company and strpos(lower(u.email),lower(btrim(p_search)))>0
   and exists(select from public.studio_promotional_consent consent where consent.tenant_id=p_tenant
    and consent.company_code=p_company and consent.auth_user_id=u.id and consent.enabled)
   order by u.email limit 20) r),'[]'::jsonb);
 elsif p_action='enqueue' then
  if p_id is null or (p_scheduled_at < now() - interval '1 minute') or (p_scheduled_at > now() + interval '365 days') then
   raise exception 'Invalid identifier or schedule' using errcode='22023';
  end if;
  if p_recipients is null or cardinality(p_recipients)>100 or exists(
   select from unnest(p_recipients) as r(id) where r.id is null or not exists(
    select from public.customer_auth_links l where l.tenant_id=p_tenant and l.company_code=p_company and l.auth_user_id=r.id)
  ) then raise exception 'Invalid customer selection' using errcode='22023'; end if;
  insert into public.studio_notification_campaigns(id,tenant_id,company_code,created_by,title,body,route,image_url,scheduled_at,audience,recipients)
   values(p_id,p_tenant,p_company,auth.uid(),btrim(p_title),btrim(p_body),p_route,nullif(btrim(p_image),''),greatest(now(),p_scheduled_at),
    case when cardinality(p_recipients)=0 then 'all' else 'selected' end,p_recipients)
   on conflict (id) do nothing;
  if not exists(select from public.studio_notification_campaigns j where j.id=p_id and j.tenant_id=p_tenant and j.company_code=p_company and j.created_by=auth.uid()) then
   raise exception 'Invalid campaign identifier' using errcode='22023';
  end if;
 elsif p_action='cancel' then
  update public.studio_notification_campaigns j set status='cancelled',finished_at=now()
   where j.id=p_id and j.tenant_id=p_tenant and j.company_code=p_company and j.status='queued';
  if not found then raise exception 'Campaign is no longer queued' using errcode='22023'; end if;
 elsif p_action is distinct from 'list' then raise exception 'Invalid notification action' using errcode='22023';
 end if;
 return coalesce((select jsonb_agg(r order by r.created_at desc) from (
  select id,title,body,route,image_url,audience,scheduled_at,status,created_at,finished_at,target_count,sent_count,failed_count
   from public.studio_notification_campaigns where tenant_id=p_tenant and company_code=p_company order by created_at desc limit 50
 ) r),'[]'::jsonb);
end $$;
revoke all on function public.studio_notification_center(bigint,text,text,uuid,text,text,text,text,timestamptz,uuid[],text) from public,anon,authenticated;
grant execute on function public.studio_notification_center(bigint,text,text,uuid,text,text,text,text,timestamptz,uuid[],text) to authenticated;

create function public.claim_studio_notification() returns jsonb language plpgsql security definer set search_path='' as $$
declare c public.studio_notification_campaigns; devices jsonb;
begin
 update public.studio_notification_campaigns set status='review',finished_at=now()
 where status='sending' and claimed_at < now()-interval '15 minutes';
 select j.* into c from public.studio_notification_campaigns j where j.status='queued' and j.scheduled_at<=now()
 order by j.scheduled_at,j.id limit 1 for update skip locked;
 if not found then return null; end if;
 if not public.studio_notification_admin(c.tenant_id,c.company_code,c.created_by) then
  update public.studio_notification_campaigns set status='cancelled',finished_at=now() where id=c.id;
  return null;
 end if;
 select coalesce(jsonb_agg(t),'[]') into devices from (
   select distinct on (d.fcm_token) d.id,d.user_id,d.fcm_token from public.push_device_tokens d
   where d.is_active and d.platform='android' and (c.audience='all' or d.user_id=any(c.recipients))
    and exists(select from public.customer_auth_links l where l.auth_user_id=d.user_id and l.tenant_id=c.tenant_id and l.company_code=c.company_code)
    and exists(select from public.studio_promotional_consent consent
      where consent.tenant_id=c.tenant_id and consent.company_code=c.company_code and consent.auth_user_id=d.user_id and consent.enabled)
   order by d.fcm_token,d.id limit 201
 ) t;
 if jsonb_array_length(devices)>200 then
  update public.studio_notification_campaigns set status='review',finished_at=now() where id=c.id;
  return null;
 end if;
 update public.studio_notification_campaigns set status='sending',claimed_at=now(),target_count=jsonb_array_length(devices) where id=c.id;
 return jsonb_build_object('id',c.id,'title',c.title,'body',c.body,'route',c.route,'image',c.image_url,'devices',devices);
end $$;
revoke all on function public.claim_studio_notification() from public,anon,authenticated;
grant execute on function public.claim_studio_notification() to service_role;
commit;

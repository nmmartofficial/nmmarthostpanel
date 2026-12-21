begin;
set local lock_timeout='3s';
create table public.bell_preferences(
 tenant bigint, company text, member uuid, enabled boolean not null default true,
 sound boolean not null default true, new_order boolean not null default true,
 cancelled boolean not null default true, low_stock boolean not null default true,
 revision int not null default 0, primary key(tenant,company,member));
create table public.bell_events(
 id bigint generated always as identity primary key, tenant bigint not null, company text not null,
 kind text not null, body text not null, created timestamptz not null default now(),
 member uuid, device uuid, ticket uuid unique, delivery text);
create index bell_recent on public.bell_events(tenant,company,id desc);
alter table public.bell_preferences enable row level security;
alter table public.bell_events enable row level security;
revoke all on public.bell_preferences,public.bell_events from public,anon,authenticated;

create function public.bell_queue(t bigint,c text,k text,b text,u uuid default null,d uuid default null)
returns void language plpgsql security definer set search_path='' as $$
declare token uuid; event_id bigint;
begin
 if k<>'new_order' then token:=gen_random_uuid(); end if;
 insert into public.bell_events(tenant,company,kind,body,member,device,ticket,delivery)
 values(t,c,k,left(b,200),u,d,token,case when token is not null then 'Queued' end) returning id into event_id;
 if token is not null then
   perform net.http_post(url:='https://mggkadgemqcyybsplkqc.supabase.co/functions/v1/new-order-notification',
     body:=jsonb_build_object('bell',token),timeout_milliseconds:=15000);
 end if;
end $$;

create function public.bell_capture() returns trigger language plpgsql security definer set search_path='' as $$
declare boundary numeric;
begin
 if new.tenant_id is null or new.company_code is null then return new; end if;
 if tg_table_name='orders' then
   if tg_op='INSERT' then
     perform public.bell_queue(new.tenant_id,new.company_code,'new_order','Order #'||coalesce(new.order_number,new.id::text));
   elsif (lower(coalesce(new.status::text,'')) in ('cancelled','canceled') or lower(coalesce(new.order_status::text,'')) in ('cancelled','canceled'))
     and lower(coalesce(old.status::text,'')) not in ('cancelled','canceled')
     and lower(coalesce(old.order_status::text,'')) not in ('cancelled','canceled') then
     perform public.bell_queue(new.tenant_id,new.company_code,'cancelled','Order #'||coalesce(new.order_number,new.id::text)||' cancelled');
   end if;
 else
   boundary:=coalesce(new.low_stock_threshold,5);
   if new.is_active and new.stock<=boundary and (old.stock is null or old.stock>coalesce(old.low_stock_threshold,5)) then
     perform public.bell_queue(new.tenant_id,new.company_code,'low_stock',left(coalesce(new.name,new.id::text),120)||' · Stock '||new.stock);
   end if;
 end if;
 return new;
exception when others then
 raise warning 'Bell event skipped (%)',sqlstate;
 return new;
end $$;

create function public.bell_center(p_tenant bigint,p_company text,p_patch jsonb default null,p_test uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); pref public.bell_preferences; items jsonb;
begin
 if not exists(select from public.admin_users a join public.companies c on c.id=a.tenant_id and c.company_code=a.company_code
 where a.auth_user_id=u and a.tenant_id=p_tenant and a.company_code=p_company and a.is_active and c.is_active
 and lower(a.status)='active' and lower(c.status)='active' and lower(a.role) in ('admin','manager','super_admin')) then
 raise exception 'Access denied' using errcode='42501'; end if;
 insert into public.bell_preferences(tenant,company,member) values(p_tenant,p_company,u) on conflict do nothing;
 select * into pref from public.bell_preferences where tenant=p_tenant and company=p_company and member=u for update;
 if p_patch is not null then
   if pref.revision is distinct from (p_patch->>'revision')::int then raise exception 'Reload settings'; end if;
   update public.bell_preferences set enabled=(p_patch->>'enabled')::boolean,sound=(p_patch->>'sound')::boolean,
     new_order=(p_patch->>'new_order')::boolean,cancelled=(p_patch->>'cancelled')::boolean,
     low_stock=(p_patch->>'low_stock')::boolean,revision=revision+1
    where tenant=p_tenant and company=p_company and member=u returning * into pref;
 end if;
 if p_test is not null then
   if not pref.enabled or not exists(select from public.admin_device_tokens where id=p_test and auth_user_id=u and tenant_id=p_tenant
     and company_code=p_company and platform='web' and is_active) then raise exception 'Device unavailable'; end if;
   if exists(select from public.bell_events where tenant=p_tenant and company=p_company and member=u and created>now()-interval '30 seconds')
     then raise exception 'Wait 30 seconds'; end if;
   perform public.bell_queue(p_tenant,p_company,'test','Test notification from NM Mart',u,p_test);
 end if;
 select jsonb_agg(x order by id desc) into items from (
   select id,kind,body,created,case when delivery in ('Queued','Sending') and created<now()-interval '2 minutes' then 'Unconfirmed' else delivery end delivery
   from public.bell_events where tenant=p_tenant and company=p_company and (member is null or member=u) order by id desc limit 50
 ) x;
 return jsonb_build_object('preferences',to_jsonb(pref)-'tenant'-'company'-'member','events',coalesce(items,'[]'));
end $$;

create function public.bell_claim(p_ticket uuid) returns jsonb language sql security definer set search_path='' as $$
 update public.bell_events set ticket=null,delivery='Sending'
 where ticket=p_ticket and created>now()-interval '5 minutes'
 returning jsonb_build_object('id',id::text,'tenant_id',tenant::text,'company_code',company,'kind',kind,'body',body,'device',device,'member',member)
$$;
create function public.bell_targets(t bigint,c text,k text,d uuid,u uuid)
returns table(id uuid,device_token text,sound boolean) language sql security definer set search_path='' as $$
 select distinct a.id,a.device_token::text,coalesce(p.sound,true)
 from public.admin_device_tokens a join public.admin_users m on m.auth_user_id=a.auth_user_id and m.tenant_id=a.tenant_id and m.company_code=a.company_code
 join public.companies b on b.id=m.tenant_id and b.company_code=m.company_code
 left join public.bell_preferences p on p.member=a.auth_user_id and p.tenant=t and p.company=c
 where a.tenant_id=t and a.company_code=c and a.platform='web' and a.is_active and m.is_active and b.is_active
 and lower(m.status)='active' and lower(b.status)='active' and lower(m.role) in ('admin','manager','super_admin')
 and coalesce(p.enabled,true) and case k when 'test' then a.id=d and a.auth_user_id=u
 when 'new_order' then coalesce(p.new_order,true) when 'cancelled' then coalesce(p.cancelled,true)
 when 'low_stock' then coalesce(p.low_stock,true) else false end
$$;
revoke all on function public.bell_capture(),public.bell_queue(bigint,text,text,text,uuid,uuid),public.bell_center(bigint,text,jsonb,uuid),public.bell_claim(uuid),public.bell_targets(bigint,text,text,uuid,uuid) from public,anon,authenticated;
grant execute on function public.bell_center(bigint,text,jsonb,uuid) to authenticated;
grant execute on function public.bell_claim(uuid),public.bell_targets(bigint,text,text,uuid,uuid) to service_role;
grant select,update(delivery) on public.bell_events to service_role;
create trigger bell_orders after insert or update of status,order_status on public.orders for each row execute function public.bell_capture();
create trigger bell_stock after update of stock on public.products for each row execute function public.bell_capture();
commit;

-- Standalone App Studio settings. Applying this migration does not publish settings.
begin;
create function public.valid_smart_commerce(c jsonb) returns boolean
language plpgsql immutable set search_path='' as $$
declare x jsonb; y jsonb; k text; a text; b text; dates date[]:='{}'; ranges jsonb:='[]';
begin
 if jsonb_typeof(c) is distinct from 'object' or octet_length(c::text)>60000
 or not(c ?& array['version','festivals','synonyms','substitutions','recommendations','buyAgain','delivery'])
 or c-array['version','festivals','synonyms','substitutions','recommendations','buyAgain','delivery']<>'{}'::jsonb
 or c->'version' is distinct from '1'::jsonb then return false; end if;
 if jsonb_typeof(c->'festivals') is distinct from 'array' or jsonb_array_length(c->'festivals')>12
 or jsonb_typeof(c->'synonyms') is distinct from 'array' or jsonb_array_length(c->'synonyms')>50
 or jsonb_typeof(c->'substitutions') is distinct from 'array' or jsonb_array_length(c->'substitutions')>100 then return false; end if;
 for x in select value from jsonb_array_elements(c->'festivals') loop
  if jsonb_typeof(x) is distinct from 'object' or not(x ?& array['name','start','end','primary','accent','image'])
  or x-array['name','start','end','primary','accent','image']<>'{}'::jsonb
  or exists(select from jsonb_each(x) where jsonb_typeof(value)<>'string')
  or length(btrim(x->>'name')) not between 1 and 60
  or x->>'start' !~ '^\d{4}-\d\d-\d\d$' or x->>'end' !~ '^\d{4}-\d\d-\d\d$'
  or x->>'primary' !~ '^#[0-9a-fA-F]{6}$' or x->>'accent' !~ '^#[0-9a-fA-F]{6}$'
  or length(x->>'image')>1024 or (x->>'image'<>'' and (x->>'image' !~ '^https://[a-zA-Z0-9.-]+(/[^[:space:]]*)?$' or strpos(x->>'image',chr(92))>0))
  then return false; end if;
  if (x->>'start')::date>(x->>'end')::date then return false; end if;
  for y in select value from jsonb_array_elements(ranges) loop
   if (x->>'start')::date<=(y->>'end')::date and (y->>'start')::date<=(x->>'end')::date then return false; end if;
  end loop;
  ranges:=ranges||jsonb_build_array(x);
 end loop;
 for x in select value from jsonb_array_elements(c->'synonyms') loop
  if jsonb_typeof(x) is distinct from 'array' or jsonb_array_length(x) not between 2 and 8
   or exists(select from jsonb_array_elements(x) t where jsonb_typeof(t)<>'string' or length(btrim(t#>>'{}')) not between 1 and 60)
   or (select count(distinct lower(btrim(t#>>'{}'))) from jsonb_array_elements(x) t)<>jsonb_array_length(x) then return false; end if;
 end loop;
 for x in select value from jsonb_array_elements(c->'substitutions') loop
  if jsonb_typeof(x) is distinct from 'object' or not(x ?& array['product','alternatives'])
   or x-array['product','alternatives']<>'{}'::jsonb or jsonb_typeof(x->'product')<>'string'
   or x->>'product' !~ '^[1-9][0-9]{0,14}$' or jsonb_typeof(x->'alternatives')<>'array'
   or jsonb_array_length(x->'alternatives') not between 1 and 8 then return false; end if;
  if exists(select from jsonb_array_elements(x->'alternatives') t where jsonb_typeof(t)<>'string'
    or t#>>'{}' !~ '^[1-9][0-9]{0,14}$' or t=x->'product')
   or (select count(distinct t) from jsonb_array_elements(x->'alternatives') t)<>jsonb_array_length(x->'alternatives') then return false; end if;
 end loop;
 if (select count(distinct t->>'product') from jsonb_array_elements(c->'substitutions') t)<>jsonb_array_length(c->'substitutions') then return false; end if;
 foreach k in array array['recommendations','buyAgain'] loop
  x:=c->k;
  if jsonb_typeof(x) is distinct from 'object' or not(x ?& array['enabled','limit']) or x-array['enabled','limit']<>'{}'::jsonb
  or jsonb_typeof(x->'enabled')<>'boolean' or jsonb_typeof(x->'limit')<>'number'
  or x->>'limit' !~ '^([1-9]|[12][0-9]|30)$' then return false; end if;
 end loop;
 x:=c->'delivery';
 if jsonb_typeof(x) is distinct from 'object' or not(x ?& array['enabled','slots']) or x-array['enabled','slots']<>'{}'::jsonb
 or jsonb_typeof(x->'enabled')<>'boolean' or jsonb_typeof(x->'slots')<>'array' or jsonb_array_length(x->'slots')>40 then return false; end if;
 ranges:='[]';
 for x in select value from jsonb_array_elements(c->'delivery'->'slots') loop
  if jsonb_typeof(x) is distinct from 'object' or not(x ?& array['day','start','end','capacity'])
   or x-array['day','start','end','capacity']<>'{}'::jsonb
   or jsonb_typeof(x->'day')<>'number' or x->>'day' !~ '^[1-7]$'
   or jsonb_typeof(x->'capacity')<>'number' or x->>'capacity' !~ '^([1-9][0-9]{0,2}|1000)$'
   or jsonb_typeof(x->'start')<>'string' or jsonb_typeof(x->'end')<>'string'
   or x->>'start' !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' or x->>'end' !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
   or x->>'start'>=x->>'end' then return false; end if;
  for y in select value from jsonb_array_elements(ranges) loop
   if x->'day'=y->'day' and x->>'start'<y->>'end' and y->>'start'<x->>'end' then return false; end if;
  end loop;
  ranges:=ranges||jsonb_build_array(x);
 end loop;
 return true;
exception when data_exception then return false;
end $$;

create table public.studio_smart_commerce (
 tenant_id bigint not null, company_code text not null, revision bigint not null default 0,
 live jsonb not null, draft jsonb, history jsonb not null default '[]', primary key(tenant_id,company_code),
 check(public.valid_smart_commerce(live)), check(draft is null or public.valid_smart_commerce(draft))
);
alter table public.studio_smart_commerce enable row level security;
revoke all on public.studio_smart_commerce from public,anon,authenticated;

create function public.smart_commerce_defaults() returns jsonb language sql immutable set search_path='' as $$
 select '{"version":1,"festivals":[],"synonyms":[],"substitutions":[],"recommendations":{"enabled":false,"limit":6},"buyAgain":{"enabled":true,"limit":12},"delivery":{"enabled":false,"slots":[]}}'::jsonb
$$;

-- Only active store settings intended for customers are returned.
create function public.read_smart_commerce(p_tenant bigint,p_company text) returns jsonb
language sql stable security definer set search_path='' as $$
 select coalesce(s.live,public.smart_commerce_defaults()) from public.companies c
 left join public.studio_smart_commerce s on s.tenant_id=c.id and s.company_code=c.company_code
 where c.id=p_tenant and c.company_code=p_company and c.is_active and lower(c.status)='active'
$$;

create function public.manage_smart_commerce(p_tenant bigint,p_company text,p_action text default 'read',
 p_revision bigint default null,p_config jsonb default null,p_history_index integer default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare s public.studio_smart_commerce; h jsonb; n integer;
begin
 if not exists(select from public.admin_users a join public.companies c on a.tenant_id=c.id and a.company_code=c.company_code
 where a.auth_user_id=auth.uid() and c.id=p_tenant and c.company_code=p_company and a.is_active
 and lower(a.status)='active' and c.is_active and lower(c.status)='active' and lower(a.role) in ('admin','super_admin'))
 then raise exception 'Access denied' using errcode='42501'; end if;
 if p_action not in ('read','draft','publish','discard','restore') then raise exception 'Invalid action'; end if;
 insert into public.studio_smart_commerce(tenant_id,company_code,live)
 values(p_tenant,p_company,public.smart_commerce_defaults()) on conflict do nothing;
 select * into s from public.studio_smart_commerce where tenant_id=p_tenant and company_code=p_company for update;
 if p_action<>'read' then
  if p_revision is distinct from s.revision then raise exception 'Reload changes'; end if;
  if p_action in ('draft','publish') and not public.valid_smart_commerce(p_config) then
   raise exception 'Invalid settings' using errcode='22023'; end if;
  h:=s.history;
  if p_action='publish' then
   h:=jsonb_build_array(s.live)||h;
   select coalesce(jsonb_agg(value order by ord),'[]'::jsonb) into h
   from jsonb_array_elements(h) with ordinality t(value,ord) where ord<=10;
   s.live:=p_config; s.draft:=null; s.history:=h;
  elsif p_action='draft' then s.draft:=p_config;
  elsif p_action='discard' then s.draft:=null;
  elsif p_action='restore' then
   if p_history_index is null or p_history_index<0 or p_history_index>=jsonb_array_length(h) then raise exception 'Invalid history index'; end if;
   s.draft:=h->p_history_index;
  end if;
  s.revision:=s.revision+1;
  update public.studio_smart_commerce set revision=s.revision,live=s.live,draft=s.draft,history=s.history
  where tenant_id=p_tenant and company_code=p_company;
 end if;
 return jsonb_build_object('revision',s.revision,'live',s.live,'draft',s.draft,'history',s.history);
end $$;

create function public.smart_festival_at(c jsonb,at_time timestamptz) returns jsonb
language sql stable set search_path='' as $$
 select f from jsonb_array_elements(c->'festivals') f
 where (at_time at time zone 'Asia/Kolkata')::date between (f->>'start')::date and (f->>'end')::date limit 1
$$;
create function public.smart_search_terms(c jsonb,q text) returns text[]
language sql immutable set search_path='' as $$
 with groups as (select g from jsonb_array_elements(c->'synonyms') g),
 terms as (select lower(btrim(left(q,100))) t union
 select lower(btrim(v#>>'{}')) from groups cross join lateral jsonb_array_elements(g) v
 where exists(select from jsonb_array_elements(g) w where lower(btrim(w#>>'{}'))=lower(btrim(left(q,100)))))
 select coalesce(array_agg(t) filter(where t<>''),'{}'::text[]) from terms
$$;
create function public.smart_catalog_search(p_tenant bigint,p_company text,p_query text,p_limit integer default 20)
returns table(product_id bigint,product_name text) language sql stable security invoker set search_path='' as $$
 with terms as (select unnest(public.smart_search_terms(public.read_smart_commerce(p_tenant,p_company),p_query)) term)
 select p.id,p.name::text from public.products p where p.tenant_id=p_tenant and p.company_code=p_company
 and p.is_active and length(btrim(p_query))>=2 and exists(select from terms where strpos(lower(p.name),term)>0 or p.barcode=term)
 order by (lower(p.name)=lower(btrim(p_query))) desc,p.id limit greatest(1,least(coalesce(p_limit,20),50))
$$;
create function public.smart_substitutes(p_tenant bigint,p_company text,p_product bigint)
returns table(product_id bigint,product_name text) language sql stable security invoker set search_path='' as $$
 with rules as (select jsonb_array_elements(public.read_smart_commerce(p_tenant,p_company)->'substitutions') r),
 ids as (select jsonb_array_elements_text(r->'alternatives') id from rules where r->>'product'=p_product::text)
 select p.id,p.name::text from ids join public.products p on p.id::text=ids.id
 where p.tenant_id=p_tenant and p.company_code=p_company and p.is_active and p.stock>0 and p.id<>p_product
$$;
create function public.smart_related(p_tenant bigint,p_company text,p_product bigint)
returns table(product_id bigint,product_name text) language sql stable security invoker set search_path='' as $$
 with cfg as (select public.read_smart_commerce(p_tenant,p_company)->'recommendations' r),
 source as (select category_id from public.products where id=p_product and tenant_id=p_tenant and company_code=p_company)
 select p.id,p.name::text from public.products p,cfg,source where cfg.r->>'enabled'='true'
 and p.tenant_id=p_tenant and p.company_code=p_company and p.category_id=source.category_id
 and p.is_active and p.stock>0 and p.id<>p_product order by p.id
 limit (select coalesce((r->>'limit')::int,0) from cfg)
$$;
-- Customer identity is taken from the session, never from a supplied customer ID.
create function public.smart_buy_again(p_tenant bigint,p_company text)
returns table(product_id bigint,product_name text) language sql stable security invoker set search_path='' as $$
 with cfg as (select public.read_smart_commerce(p_tenant,p_company)->'buyAgain' r),
 recent as (
  select i.product_id,max(o.created_at) last_order from public.orders o
  join public.order_items i on i.order_id=o.id and i.tenant_id=o.tenant_id and i.company_code=o.company_code
  where auth.uid() is not null and o.customer_id=auth.uid() and o.tenant_id=p_tenant and o.company_code=p_company
  and not coalesce(i.is_returned,false) group by i.product_id
 )
 select p.id,p.name::text from recent r join public.products p on p.id=r.product_id
 cross join cfg where cfg.r->>'enabled'='true' and p.tenant_id=p_tenant and p.company_code=p_company
 and p.is_active and p.stock>0 order by r.last_order desc,p.id
 limit (select coalesce((r->>'limit')::int,0) from cfg)
$$;
revoke all on function public.smart_buy_again(bigint,text) from public,anon;
grant execute on function public.smart_buy_again(bigint,text) to authenticated;
-- Schedule information only. Checkout must reserve capacity atomically before promising a slot.
create function public.smart_delivery_schedule(p_tenant bigint,p_company text,p_day date)
returns setof jsonb language sql stable set search_path='' as $$
 select slot from jsonb_array_elements(public.read_smart_commerce(p_tenant,p_company)->'delivery'->'slots') slot
 where public.read_smart_commerce(p_tenant,p_company)->'delivery'->>'enabled'='true'
 and (slot->>'day')::int=extract(isodow from p_day)::int order by slot->>'start'
$$;

-- Server-only capacity holds. Checkout must call these before confirming a slot.
create table public.smart_slot_reservations (
 reservation_id uuid primary key, tenant_id bigint not null, company_code text not null,
 slot_date date not null, slot_start text not null, state text not null check(state in ('held','confirmed','released')),
 expires_at timestamptz not null, order_ref text
);
create index smart_slot_capacity on public.smart_slot_reservations(tenant_id,company_code,slot_date,slot_start,state);
alter table public.smart_slot_reservations enable row level security;
revoke all on public.smart_slot_reservations from public,anon,authenticated;
grant select,insert,update on public.smart_slot_reservations to service_role;
create function public.hold_smart_slot(p_tenant bigint,p_company text,p_day date,p_start text,p_id uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare slot jsonb; prior public.smart_slot_reservations; used integer;
begin
 if p_id is null or p_day is null or p_start is null or
  (p_day+p_start::time) <= (now() at time zone 'Asia/Kolkata') then raise exception 'Slot is in the past'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_tenant::text||':'||p_company||':'||p_day::text||':'||p_start,0));
 select * into prior from public.smart_slot_reservations where reservation_id=p_id;
 if found then
  if prior.tenant_id<>p_tenant or prior.company_code<>p_company or prior.slot_date<>p_day or prior.slot_start<>p_start
    or prior.state<>'held' or prior.expires_at<=now() then raise exception 'Reservation ID unavailable'; end if;
  return jsonb_build_object('id',p_id,'expiresAt',prior.expires_at);
 end if;
 select x into slot from public.smart_delivery_schedule(p_tenant,p_company,p_day) x where x->>'start'=p_start;
 if slot is null then raise exception 'Slot unavailable'; end if;
 select count(*) into used from public.smart_slot_reservations where tenant_id=p_tenant and company_code=p_company
 and slot_date=p_day and slot_start=p_start and (state='confirmed' or (state='held' and expires_at>now()));
 if used>=(slot->>'capacity')::int then raise exception 'Slot full'; end if;
 insert into public.smart_slot_reservations values(p_id,p_tenant,p_company,p_day,p_start,'held',now()+interval '10 minutes',null)
 returning * into prior;
 return jsonb_build_object('id',p_id,'expiresAt',prior.expires_at);
end $$;
create function public.finish_smart_slot(p_id uuid,p_order_ref text,p_release boolean default false)
returns boolean language plpgsql security invoker set search_path='' as $$
declare r public.smart_slot_reservations;
begin
 select * into r from public.smart_slot_reservations where reservation_id=p_id for update;
 if not found then return false; end if;
 if p_release then
  update public.smart_slot_reservations set state='released' where reservation_id=p_id;
  return true;
 end if;
 if p_order_ref is null or length(btrim(p_order_ref)) not between 1 and 100 then return false; end if;
 if r.state='confirmed' then return r.order_ref=p_order_ref; end if;
 if r.state<>'held' or r.expires_at<=now() then return false; end if;
 update public.smart_slot_reservations set state='confirmed',order_ref=p_order_ref where reservation_id=p_id;
 return true;
end $$;
revoke all on function public.hold_smart_slot(bigint,text,date,text,uuid),public.finish_smart_slot(uuid,text,boolean) from public,anon,authenticated;
grant execute on function public.hold_smart_slot(bigint,text,date,text,uuid),public.finish_smart_slot(uuid,text,boolean) to service_role;
revoke all on function public.manage_smart_commerce(bigint,text,text,bigint,jsonb,integer) from public,anon;
grant execute on function public.manage_smart_commerce(bigint,text,text,bigint,jsonb,integer) to authenticated;
revoke all on function public.read_smart_commerce(bigint,text) from public;
grant execute on function public.read_smart_commerce(bigint,text) to anon,authenticated;
-- Internal helpers are invoker-only and contain no privileged data.
commit;

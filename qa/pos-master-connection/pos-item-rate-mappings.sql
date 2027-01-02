-- Staging candidate. Saving tiers does not activate any checkout pricing rule.
begin;
create function nm_access.valid_pos_rate_tiers(payload jsonb) returns boolean
language plpgsql immutable security invoker set search_path = '' as $$
declare tier jsonb; seen numeric[] := array[]::numeric[]; q numeric; r numeric; d numeric;
begin
  if jsonb_typeof(payload) is distinct from 'array' then return false; end if;
  if jsonb_array_length(payload) not between 1 and 5 then return false; end if;
  for tier in select value from jsonb_array_elements(payload)
  loop
    if jsonb_typeof(tier) is distinct from 'object' then return false; end if;
    if not (tier ? 'qty' and tier ? 'rate' and tier ? 'discount') or
      (select count(*) from jsonb_object_keys(tier))<>3 or
      jsonb_typeof(tier->'qty') is distinct from 'number' or
      jsonb_typeof(tier->'rate') is distinct from 'number' or
      jsonb_typeof(tier->'discount') is distinct from 'number' then return false; end if;
    q:=(tier->>'qty')::numeric; r:=(tier->>'rate')::numeric; d:=(tier->>'discount')::numeric;
    if q<=0 or q>999999 or q<>round(q,3) or q=any(seen) or
      r<0 or r>9999999 or r<>round(r,2) or d<0 or d>100 or d<>round(d,2)
    then return false; end if;
    seen:=array_append(seen,q);
  end loop;
  return true;
end;
$$;
revoke all on function nm_access.valid_pos_rate_tiers(jsonb) from public,anon,authenticated;
grant execute on function nm_access.valid_pos_rate_tiers(jsonb) to authenticated;

create table public.pos_item_rate_mappings (
  id uuid primary key default gen_random_uuid(),
  tenant_id bigint not null check (tenant_id>0),
  company_code text not null check (char_length(company_code) between 1 and 32),
  product_id bigint not null references public.products(id) on delete restrict,
  tiers jsonb not null check (nm_access.valid_pos_rate_tiers(tiers)),
  is_active boolean not null default true,
  revision integer not null default 1 check (revision>0),
  updated_at timestamptz not null default statement_timestamp(),
  updated_by uuid not null default auth.uid()
);
create unique index pos_item_rates_one_active_mapping on public.pos_item_rate_mappings(tenant_id,company_code,product_id)
  where is_active;
alter table public.pos_item_rate_mappings enable row level security;
alter table public.pos_item_rate_mappings force row level security;
revoke all on table public.pos_item_rate_mappings from public,anon,authenticated;
grant select on table public.pos_item_rate_mappings to authenticated;
grant insert(tenant_id,company_code,product_id,tiers) on public.pos_item_rate_mappings to authenticated;
grant update(tiers,is_active) on public.pos_item_rate_mappings to authenticated;
create policy pos_item_rate_read on public.pos_item_rate_mappings for select to authenticated
  using (nm_access.is_admin(tenant_id,company_code));
create policy pos_item_rate_insert on public.pos_item_rate_mappings for insert to authenticated
  with check (nm_access.is_admin(tenant_id,company_code) and exists (
    select from public.products p where p.id=pos_item_rate_mappings.product_id and p.tenant_id=pos_item_rate_mappings.tenant_id
      and p.company_code=pos_item_rate_mappings.company_code and coalesce(p.is_active,true) and not coalesce(p.is_deleted,false)
  ));
create policy pos_item_rate_update on public.pos_item_rate_mappings for update to authenticated
  using (nm_access.is_admin(tenant_id,company_code))
  with check (nm_access.is_admin(tenant_id,company_code) and (not is_active or exists (
    select from public.products p where p.id=pos_item_rate_mappings.product_id and p.tenant_id=pos_item_rate_mappings.tenant_id
      and p.company_code=pos_item_rate_mappings.company_code and coalesce(p.is_active,true) and not coalesce(p.is_deleted,false)
  )));
create function nm_access.pos_item_rate_revision() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  new.revision := old.revision + 1;
  new.updated_at := statement_timestamp();
  new.updated_by := auth.uid();
  return new;
end;
$$;
revoke all on function nm_access.pos_item_rate_revision() from public,anon,authenticated;
create trigger pos_item_rate_revision before update on public.pos_item_rate_mappings
for each row execute function nm_access.pos_item_rate_revision();
commit;

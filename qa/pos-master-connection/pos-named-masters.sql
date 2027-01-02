-- Staging candidate only. This is not a production migration, and does not
-- install or bind a printer, assign customer types or affect bill pricing.
begin;
create table public.pos_named_masters (
  id uuid primary key default gen_random_uuid(),
  tenant_id bigint not null check (tenant_id > 0),
  company_code text not null check (char_length(company_code) between 1 and 32),
  kind text not null check (kind in ('size','counter','branch','customer_type')),
  name text not null check (name=btrim(name) and char_length(name) between 1 and 40 and name !~ '[[:cntrl:]]'),
  printer_label text check (printer_label is null or (kind='counter' and
    printer_label=btrim(printer_label) and char_length(printer_label) between 1 and 120 and printer_label !~ '[[:cntrl:]]')),
  is_active boolean not null default true,
  revision integer not null default 1 check (revision > 0),
  updated_at timestamptz not null default statement_timestamp(),
  updated_by uuid not null default auth.uid()
);
create unique index pos_named_masters_unique_name
  on public.pos_named_masters(tenant_id,company_code,kind,lower(name));
alter table public.pos_named_masters enable row level security;
alter table public.pos_named_masters force row level security;
revoke all on table public.pos_named_masters from public, anon, authenticated;
grant select on table public.pos_named_masters to authenticated;
grant insert(tenant_id,company_code,kind,name,printer_label) on public.pos_named_masters to authenticated;
grant update(name,printer_label,is_active) on public.pos_named_masters to authenticated;
create policy pos_named_master_read on public.pos_named_masters for select to authenticated
  using (nm_access.is_admin(tenant_id,company_code));
create policy pos_named_master_create on public.pos_named_masters for insert to authenticated
  with check (nm_access.is_admin(tenant_id,company_code));
create policy pos_named_master_change on public.pos_named_masters for update to authenticated
  using (nm_access.is_admin(tenant_id,company_code))
  with check (nm_access.is_admin(tenant_id,company_code));

create function nm_access.pos_named_master_revision() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  new.revision := old.revision + 1;
  new.updated_at := statement_timestamp();
  new.updated_by := auth.uid();
  return new;
end;
$$;
revoke execute on function nm_access.pos_named_master_revision() from public, anon, authenticated;
create trigger pos_named_master_revision before update on public.pos_named_masters
for each row execute function nm_access.pos_named_master_revision();
commit;

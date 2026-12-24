-- Additive deployment on the reviewed NM Mart AppHost. No data is changed by applying this file.
begin;

create function public.admin_main_category_status(
  p_category_id bigint,
  p_target_active boolean default null,
  p_expected jsonb default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_category public.categories%rowtype;
  v_snapshot jsonb;
  v_products jsonb;
  v_subcategories jsonb;
begin
  if auth.uid() is null or p_category_id is null then
    raise exception 'Active store inventory access required' using errcode='42501';
  end if;
  select c.* into v_category from public.categories c
    where c.id=p_category_id and c.is_deleted is distinct from true and exists (
      select 1 from public.admin_users a join public.companies s on s.id=a.tenant_id and s.company_code=a.company_code
      where a.auth_user_id=auth.uid() and a.tenant_id=c.tenant_id and a.company_code=c.company_code
        and a.is_active and a.status='active' and s.is_active and s.status='active'
        and a.role in ('super_admin','admin','inventory_head','inventory','inventory_manager','stock_manager','store_manager','purchase_manager')
    ) for update;
  if not found then raise exception 'Active store inventory access required' using errcode='42501'; end if;

  with links as (
    select p.id,p.name from public.products p
      where p.tenant_id=v_category.tenant_id and p.company_code=v_category.company_code and p.is_deleted is distinct from true
        and (p.category_id=v_category.id or exists (
          select 1 from public.subcategories s where s.id=p.subcategory_id and s.category_id=v_category.id
            and s.tenant_id=v_category.tenant_id and s.company_code=v_category.company_code
        ))
  )
  select jsonb_build_object('count',(select count(*) from links),
    'names',coalesce((select jsonb_agg(name order by name,id) from (select id,name from links order by name,id limit 8) s),'[]'::jsonb))
    into v_products;

  with links as (
    select s.id,s.name from public.subcategories s where s.category_id=v_category.id
      and s.tenant_id=v_category.tenant_id and s.company_code=v_category.company_code and s.is_deleted is distinct from true
  )
  select jsonb_build_object('count',(select count(*) from links),
    'names',coalesce((select jsonb_agg(name order by name,id) from (select id,name from links order by name,id limit 8) s),'[]'::jsonb))
    into v_subcategories;

  v_snapshot:=jsonb_build_object('id',v_category.id::text,'name',v_category.name,
    'active',v_category.is_active is distinct from false,'updated_at',v_category.updated_at,
    'products',v_products,'subcategories',v_subcategories);
  if p_target_active is null then return v_snapshot; end if;

  if p_expected is distinct from v_snapshot then
    raise exception 'Category or linked records changed. Review the refreshed preview.' using errcode='MC001';
  end if;
  if p_target_active is distinct from (v_category.is_active is distinct from false) then
    update public.categories set is_active=p_target_active,updated_at=now()
      where id=v_category.id returning * into v_category;
    v_snapshot:=v_snapshot||jsonb_build_object('active',v_category.is_active,'updated_at',v_category.updated_at);
  end if;
  return v_snapshot;
end $$;
revoke all on function public.admin_main_category_status(bigint,boolean,jsonb) from public,anon,authenticated;
grant execute on function public.admin_main_category_status(bigint,boolean,jsonb) to authenticated;

-- Also protect stale admin tabs: a hard delete would unlink catalog data via ON DELETE SET NULL.
create function public.guard_main_category_removal()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
  if current_user in ('anon','authenticated') then
    if tg_op='DELETE' then raise exception 'Deactivate this main category instead of deleting it' using errcode='42501'; end if;
    if new.is_deleted is true and old.is_deleted is distinct from true then
      raise exception 'Deactivate this main category instead of deleting it' using errcode='42501';
    end if;
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;
revoke all on function public.guard_main_category_removal() from public,anon,authenticated;
create trigger main_categories_guard_removal before delete or update of is_deleted on public.categories
for each row execute function public.guard_main_category_removal();
commit;

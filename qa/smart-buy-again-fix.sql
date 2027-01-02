-- Read both current app order JSON and normalized order lines. No rows are changed.
create or replace function public.smart_buy_again(p_tenant bigint,p_company text)
returns table(product_id bigint,product_name text) language sql stable security invoker set search_path='' as $$
 with cfg as (select public.read_smart_commerce(p_tenant,p_company)->'buyAgain' r),
 owned as (
  select o.id,o.tenant_id,o.company_code,o.created_at,o.items from public.orders o
  where auth.uid() is not null and o.customer_id=auth.uid()
   and o.tenant_id=p_tenant and o.company_code=p_company and o.cancelled_at is null
 ),
 lines as (
  select i.product_id,o.created_at from owned o join public.order_items i
   on i.order_id=o.id and i.tenant_id=o.tenant_id and i.company_code=o.company_code
   where not coalesce(i.is_returned,false)
  union all
  select case when x->>'product_id' ~ '^[1-9][0-9]{0,14}$' then (x->>'product_id')::bigint end,o.created_at
   from owned o cross join lateral jsonb_array_elements(
    case when jsonb_typeof(o.items)='array' then o.items else '[]'::jsonb end) x
 ),
 recent as (select product_id,max(created_at) last_order from lines where product_id is not null group by product_id)
 select p.id,p.name::text from recent r join public.products p on p.id=r.product_id
 cross join cfg where cfg.r->>'enabled'='true' and p.tenant_id=p_tenant and p.company_code=p_company
 and p.is_active and p.stock>0 order by r.last_order desc,p.id
 limit (select coalesce((r->>'limit')::int,0) from cfg)
$$;

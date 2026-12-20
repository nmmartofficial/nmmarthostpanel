-- Read-only release check. An empty result means coverage, not policy correctness.
with required(name) as (values
  ('orders'), ('order_items'), ('products'), ('purchases'), ('purchase_items'),
  ('inventory_logs'), ('admin_users'), ('payment_transactions')
), coverage as (
  select required.name, case
    when c.oid is null then 'missing relation'
    when not c.relrowsecurity then 'row level security disabled'
    when not exists (select 1 from pg_policy where polrelid = c.oid) then 'no policies'
  end as issue
  from required left join pg_class c on c.relname = required.name
    and c.relnamespace = 'public'::regnamespace and c.relkind in ('r','p')
)
select * from coverage where issue is not null order by name;

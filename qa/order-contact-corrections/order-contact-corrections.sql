-- Apply only after reviewing other authenticated order writers. No historical rows are rewritten.
begin;
create table nm_order_history.contact_corrections (
  id bigint generated always as identity primary key,
  order_id bigint not null,
  tenant_id bigint not null,
  company_code text not null,
  actor uuid not null,
  corrected_at timestamptz not null default now(),
  before_contact jsonb not null,
  after_contact jsonb not null
);
alter table nm_order_history.contact_corrections enable row level security;
revoke all on nm_order_history.contact_corrections from public,anon,authenticated;

-- SECURITY INVOKER on purpose. Direct browser writes are blocked; scoped flows run via their existing approved functions.
create function nm_order_history.guard_direct_bill_edit()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
  if current_user in ('anon','authenticated') and
     jsonb_build_array(
       old.total_amount,old.total,old.subtotal,old.discount,old.total_gst,
       old.cgst_amount,old.sgst_amount,old.igst_amount,old.cess_amount,old.round_off,
       old.wallet_applied,old.amount_due,old.payment_method,old.payment_mode,old.payment_status,
       old.delivery_charge,old.packaging_charge,old.offer_discount,old.coupon_discount,old.points_discount,
       old.manual_discount_value,old.manual_discount_type,old.items,old.gst_pricing_mode,old.pos_seller_gstin,old.pos_supply_state,
       old.customer_name,old.user_mobile,old.customer_phone,old.delivery_address,old.shipping_address,old.pincode,old.landmark
     ) is distinct from jsonb_build_array(
       new.total_amount,new.total,new.subtotal,new.discount,new.total_gst,
       new.cgst_amount,new.sgst_amount,new.igst_amount,new.cess_amount,new.round_off,
       new.wallet_applied,new.amount_due,new.payment_method,new.payment_mode,new.payment_status,
       new.delivery_charge,new.packaging_charge,new.offer_discount,new.coupon_discount,new.points_discount,
       new.manual_discount_value,new.manual_discount_type,new.items,new.gst_pricing_mode,new.pos_seller_gstin,new.pos_supply_state,
       new.customer_name,new.user_mobile,new.customer_phone,new.delivery_address,new.shipping_address,new.pincode,new.landmark
     ) then
    raise exception 'Use an authorized bill correction or return action' using errcode='42501';
  end if;
  return new;
end $$;
revoke all on function nm_order_history.guard_direct_bill_edit() from public,anon,authenticated;
create trigger orders_guard_direct_bill_edit before update on public.orders
for each row execute function nm_order_history.guard_direct_bill_edit();

create function public.admin_correct_order_contact(
  p_order_id bigint,p_expected_updated_at timestamptz,p_contact jsonb
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_uid uuid := auth.uid();
  v_order public.orders%rowtype;
  v_before jsonb;
  v_after jsonb;
  v_name text;
  v_phone text;
  v_address text;
begin
  if v_uid is null then raise exception 'Not authorized to correct order contact' using errcode='42501'; end if;
  if jsonb_typeof(p_contact) is distinct from 'object' or octet_length(p_contact::text)>5000
    or not (p_contact ?& array['name','mobile','address'])
    or exists(select 1 from jsonb_each(p_contact) t where t.key not in ('name','mobile','address') or jsonb_typeof(t.value)<>'string')
  then raise exception 'Only order contact fields can be changed' using errcode='22023'; end if;

  select o.* into v_order from public.orders o where o.id=p_order_id and exists (
    select 1 from public.admin_users a join public.companies c on c.id=a.tenant_id and c.company_code=a.company_code
    where a.auth_user_id=v_uid and a.is_active and a.status='active'
      and c.is_active and c.status='active'
      and a.role in ('super_admin','admin','sales_manager')
      and a.tenant_id=o.tenant_id and a.company_code=o.company_code
  ) for update;
  if not found then raise exception 'Not authorized to correct order contact' using errcode='42501'; end if;
  if v_order.admin_archived_at is not null or coalesce(v_order.is_deleted,false)
    or v_order.invoice_generated is true or v_order.invoice_printed_at is not null
    or coalesce(v_order.order_status,v_order.status,'') not in ('pending','confirmed','packed')
    or coalesce(v_order.status,v_order.order_status,'') not in ('pending','confirmed','packed')
    or coalesce(lower(v_order.payment_status),'') not in ('pending','unpaid')
  then raise exception 'Order is paid, issued or no longer open for contact corrections' using errcode='NC002'; end if;
  if v_order.updated_at is distinct from p_expected_updated_at then
    raise exception 'Order changed. Refresh before saving a correction.' using errcode='NC001';
  end if;

  v_before := jsonb_build_object('name',coalesce(v_order.customer_name,''),
    'mobile',coalesce(nullif(v_order.user_mobile,''),v_order.customer_phone,''),
    'address',coalesce(nullif(v_order.delivery_address,''),v_order.shipping_address,''));
  v_name := case when p_contact->>'name' = v_before->>'name' then v_before->>'name' else btrim(p_contact->>'name') end;
  v_phone := case when p_contact->>'mobile' = v_before->>'mobile' then v_before->>'mobile' else btrim(p_contact->>'mobile') end;
  v_address := case when p_contact->>'address' = v_before->>'address' then v_before->>'address' else btrim(p_contact->>'address') end;
  if (v_name is distinct from v_before->>'name' and (char_length(v_name) not between 1 and 100 or v_name ~ '[[:cntrl:]]'))
    or (v_phone is distinct from v_before->>'mobile' and v_phone !~ '^(\+91[ -]?)?[6-9][0-9]{9}$')
    or (v_address is distinct from v_before->>'address' and
      (char_length(v_address) not between 1 and 500 or coalesce(v_order.pincode,'') !~ '^[1-9][0-9]{5}$' or exists (
        select 1 from regexp_matches(v_address,'(?<![0-9])[1-9][0-9]{5}(?![0-9])','g') p(match)
        where p.match[1] <> v_order.pincode
      )))
  then raise exception 'Invalid name, mobile or address. A different pincode needs a new delivery quote.' using errcode='22023'; end if;

  v_after := jsonb_build_object('name',v_name,'mobile',v_phone,'address',v_address);
  if v_after is distinct from v_before then
    update public.orders set
      customer_name=case when v_name is distinct from v_before->>'name' then v_name else v_order.customer_name end,
      user_mobile=case when v_phone is distinct from v_before->>'mobile' then v_phone else v_order.user_mobile end,
      customer_phone=case when v_phone is distinct from v_before->>'mobile' then v_phone else v_order.customer_phone end,
      delivery_address=case when v_address is distinct from v_before->>'address' then v_address else v_order.delivery_address end,
      shipping_address=case when v_address is distinct from v_before->>'address' and v_order.shipping_address is not null then v_address else v_order.shipping_address end,
      updated_at=now()
    where id=p_order_id returning * into v_order;
    insert into nm_order_history.contact_corrections(order_id,tenant_id,company_code,actor,before_contact,after_contact)
      values (v_order.id,v_order.tenant_id,v_order.company_code,v_uid,v_before,v_after);
  end if;
  return jsonb_build_object('id',v_order.id::text,'updated_at',v_order.updated_at,'customer_name',v_order.customer_name,
    'user_mobile',v_order.user_mobile,'customer_phone',v_order.customer_phone,
    'delivery_address',v_order.delivery_address,'shipping_address',v_order.shipping_address);
end $$;
revoke all on function public.admin_correct_order_contact(bigint,timestamptz,jsonb) from public,anon,authenticated;
grant execute on function public.admin_correct_order_contact(bigint,timestamptz,jsonb) to authenticated;
commit;

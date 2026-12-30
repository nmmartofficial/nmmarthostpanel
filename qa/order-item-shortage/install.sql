-- NM Mart pilot only; record as a tracked migration. No existing rows are changed by installation.
begin;
create schema nm_shortage;
revoke all on schema nm_shortage from public;
grant usage on schema nm_shortage to authenticated;
create table nm_shortage.events (
 id bigint generated always as identity primary key, order_id bigint not null, actor uuid not null,
 tenant_id bigint not null, company_code text not null, happened_at timestamptz not null default now(),
 before_item jsonb not null, after_item jsonb, qty integer not null check (qty>0),
 before_total numeric not null, after_total numeric not null
);
alter table nm_shortage.events enable row level security;
revoke all on nm_shortage.events from public,anon,authenticated;

create function nm_shortage.cancel_item(p_order_id bigint,p_product_id bigint,p_qty integer,
 p_expected_updated_at timestamptz,p_apply boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 a uuid := auth.uid();
 o public.orders%rowtype;
 v jsonb; picked jsonb; revised jsonb; v_items jsonb := '[]'::jsonb;
 qty integer; remain integer; hits integer:=0;
 unit numeric; line numeric; discount numeric; cg numeric; sg numeric; ce numeric; taxable numeric; gst numeric; cess numeric;
 orig_sub numeric:=0; orig_discount numeric:=0; orig_cg numeric:=0; orig_sg numeric:=0; orig_ce numeric:=0;
 new_sub numeric:=0; new_discount numeric:=0; new_cg numeric:=0; new_sg numeric:=0; new_ce numeric:=0;
 due numeric; changed_at timestamptz;
begin
 if a is null or p_qty is null or p_qty<=0 or p_product_id is null or p_order_id is null or p_apply is null then
  raise exception 'Authorized staff and a positive whole quantity are required' using errcode='22023';
 end if;
 select u.* into o from public.orders u where u.id=p_order_id and exists(
   select 1 from public.admin_users s join public.companies c on c.id=s.tenant_id and c.company_code=s.company_code
   where s.auth_user_id=a and s.is_active and s.status='active' and c.is_active and c.status='active'
   and s.role in ('super_admin','admin','sales_manager') and s.tenant_id=u.tenant_id and s.company_code=u.company_code
 ) for update;
 if not found then raise exception 'Order is not in your active admin store' using errcode='42501'; end if;
 if p_expected_updated_at is null or o.updated_at is distinct from p_expected_updated_at then
  raise exception 'Order changed. Reopen it before confirming.' using errcode='NS001';
 end if;
 if o.tenant_id<>1 or o.company_code<>'NMM001' then
  raise exception 'Item cancellation is not enabled for this store' using errcode='NS002';
 end if;
 if o.customer_id is null or nullif(btrim(o.idempotency_payload_hash),'') is null or o.cashier_shift_id is not null
 or o.admin_archived_at is not null or coalesce(o.is_deleted,false) or o.invoice_generated is true or o.invoice_printed_at is not null
 or coalesce(o.order_status,'') not in ('pending','confirmed','packed') or o.status is distinct from o.order_status
 or lower(coalesce(o.payment_method,''))<>'cod' or lower(coalesce(o.payment_mode,'cod'))<>'cod'
 or lower(coalesce(o.payment_status,'')) not in ('pending','unpaid')
 or nullif(btrim(o.razorpay_order_id),'') is not null or nullif(btrim(o.razorpay_payment_id),'') is not null
 or coalesce(o.wallet_applied,0)<>0 or coalesce(o.offer_discount,0)<>0 or coalesce(o.coupon_discount,0)<>0
 or coalesce(o.points_discount,0)<>0 or coalesce(o.manual_discount_value,0)<>0
 or coalesce(o.packaging_charge,0)<>0 or coalesce(o.round_off,0)<>0 or coalesce(o.igst_amount,0)<>0
 or exists(select 1 from public.order_items oi where oi.order_id=o.id)
 then raise exception 'Only open unpaid online COD orders without wallet, coupons or separate bill records are supported' using errcode='NS002'; end if;
 if jsonb_typeof(o.items) is distinct from 'array' or jsonb_array_length(o.items) not between 1 and 200
 then raise exception 'Order item snapshot could not be verified' using errcode='NS002'; end if;

 for v in select value from jsonb_array_elements(o.items) loop
  if jsonb_typeof(v) is distinct from 'object'
  or coalesce(v->>'product_id','') !~ '^[1-9][0-9]{0,18}$'
  or coalesce(v->>'quantity','') !~ '^[1-9][0-9]{0,5}$'
  or coalesce(v->>'unit_price','') !~ '^[0-9]{1,9}(\.[0-9]{1,6})?$'
  or coalesce(v->>'line_total','') !~ '^[0-9]{1,12}(\.[0-9]{1,6})?$'
  or coalesce((v->>'combo_discount')::numeric,0)<>0
  or coalesce((v->>'igst_amount')::numeric,0)<>0
  then raise exception 'Unsupported order item or combo snapshot' using errcode='NS002'; end if;
  qty:=(v->>'quantity')::integer; unit:=(v->>'unit_price')::numeric; line:=(v->>'line_total')::numeric;
  discount:=coalesce((v->>'discount_amount')::numeric,0);
  cg:=coalesce((v->>'cgst_amount')::numeric,0); sg:=coalesce((v->>'sgst_amount')::numeric,0);
  ce:=coalesce((v->>'cess_amount')::numeric,0);
  orig_sub:=orig_sub+line; orig_discount:=orig_discount+discount;
  orig_cg:=orig_cg+cg; orig_sg:=orig_sg+sg; orig_ce:=orig_ce+ce;
  if (v->>'product_id')::bigint=p_product_id then
   hits:=hits+1;
   if p_qty>qty or hits>1 then
    raise exception 'Choose one unambiguous item and a quantity still on the order' using errcode='NS002';
   end if;
   picked:=v; remain:=qty-p_qty;
   if remain=0 then continue; end if;
   if line<>round(unit*qty,2) or discount<>round(greatest(0,coalesce((v->>'mrp')::numeric,0)-unit)*qty,2)
   then raise exception 'Saved item price could not be reconciled' using errcode='NS002'; end if;
   gst:=(v->>'gst_percent')::numeric; cess:=coalesce((v->>'cess_percent')::numeric,0);
   if gst is not null and (gst not between 0 and 100 or cess not between 0 and 100)
   then raise exception 'Saved tax rate could not be verified' using errcode='NS002'; end if;
   if gst is null and (cg<>0 or sg<>0 or ce<>0 or cess<>0)
   then raise exception 'Saved tax could not be verified' using errcode='NS002'; end if;
   line:=round(unit*remain,2); discount:=round(greatest(0,coalesce((v->>'mrp')::numeric,0)-unit)*remain,2);
   if gst is not null then
    taxable:=round(line/(1+(gst+cess)/100),2); ce:=round(taxable*cess/100,2);
    cg:=round((line-taxable-ce)/2,2); sg:=line-taxable-ce-cg;
   end if;
   v:=v||jsonb_build_object('quantity',remain,'line_total',line,'discount_amount',discount);
   if gst is not null then
    v:=v||jsonb_build_object('taxable_amount',taxable,'cgst_amount',cg,'sgst_amount',sg,'cess_amount',ce);
   end if;
   revised:=v;
  end if;
  v_items:=v_items||jsonb_build_array(v);
  new_sub:=new_sub+line; new_discount:=new_discount+discount;
  new_cg:=new_cg+cg; new_sg:=new_sg+sg; new_ce:=new_ce+ce;
 end loop;
 if jsonb_array_length(v_items)=0 then
   raise exception 'This would remove the last item. Review the whole order separately.' using errcode='NS002';
 end if;
 if hits<>1 or new_sub<=0 or new_sub>=orig_sub
 or o.subtotal is distinct from orig_sub or coalesce(o.discount,0)<>orig_discount
 or coalesce(o.cgst_amount,0)<>orig_cg or coalesce(o.sgst_amount,0)<>orig_sg
 or coalesce(o.total_gst,0)<>(orig_cg+orig_sg) or coalesce(o.cess_amount,0)<>orig_ce
 or coalesce(o.delivery_charge,0)<0 or o.total is distinct from (orig_sub+coalesce(o.delivery_charge,0))
 or o.total_amount is distinct from o.total or coalesce(o.amount_due,o.total) is distinct from o.total
 then raise exception 'Order items and totals could not be reconciled. No change made.' using errcode='NS002'; end if;
 due:=new_sub+coalesce(o.delivery_charge,0);
 if p_apply then
  insert into nm_shortage.events(order_id,actor,tenant_id,company_code,before_item,after_item,qty,before_total,after_total)
  values(o.id,a,o.tenant_id,o.company_code,picked,revised,p_qty,o.total,due);
  update public.orders set items=v_items,subtotal=new_sub,discount=new_discount,
    cgst_amount=new_cg,sgst_amount=new_sg,total_gst=new_cg+new_sg,cess_amount=new_ce,
    total=due,total_amount=due,amount_due=due,updated_at=clock_timestamp() where id=o.id
    returning updated_at into changed_at;
  -- Physically missing units are not returned to saleable stock.
 end if;
 return jsonb_build_object('id',o.id,'updated_at',coalesce(changed_at,o.updated_at),'applied',p_apply,
 'quantity_cancelled',p_qty,'items',v_items,'subtotal',new_sub,'discount',new_discount,'cgst_amount',new_cg,
 'sgst_amount',new_sg,'total_gst',new_cg+new_sg,'cess_amount',new_ce,'total',due,'total_amount',due,
 'delivery_charge',coalesce(o.delivery_charge,0),'amount_due',due);
end $$;
revoke all on function nm_shortage.cancel_item(bigint,bigint,integer,timestamptz,boolean) from public,anon,authenticated;
grant execute on function nm_shortage.cancel_item(bigint,bigint,integer,timestamptz,boolean) to authenticated;
create function public.admin_cancel_order_item(p_order_id bigint,p_product_id bigint,p_qty integer,
 p_expected_updated_at timestamptz,p_apply boolean)
returns jsonb language sql security invoker set search_path='' as $$
 select nm_shortage.cancel_item(p_order_id,p_product_id,p_qty,p_expected_updated_at,p_apply)
$$;
revoke all on function public.admin_cancel_order_item(bigint,bigint,integer,timestamptz,boolean) from public,anon,authenticated;
grant execute on function public.admin_cancel_order_item(bigint,bigint,integer,timestamptz,boolean) to authenticated;
commit;

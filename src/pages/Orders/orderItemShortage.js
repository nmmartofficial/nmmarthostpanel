const roles=new Set(['super_admin','admin','sales_manager']);
const stages=new Set(['pending','confirmed','packed']);
const numericId=x=>/^[1-9]\d{0,18}$/.test(String(x??''))&&(typeof x!=='number'||Number.isSafeInteger(x));
// The readable_orders view intentionally omits the private checkout hash and customer ID.
// This is a visibility hint. The read-only server quote checks the raw order and authorization before confirmation.
export function canCancelShortage(order,user){
 return Boolean(order?.updated_at&&
  (!Object.hasOwn(order,'customer_id')||order.customer_id)&&
  (!Object.hasOwn(order,'idempotency_payload_hash')||order.idempotency_payload_hash)&&
  numericId(order.id)&&String(order.tenant_id)==='1'&&order.company_code==='NMM001'&&
  String(order.tenant_id)===String(user?.tenant_id)&&order.company_code===user?.company_code&&
  roles.has(user?.role)&&stages.has(order.order_status)&&(order.status==null||order.order_status===order.status)&&
  !order.is_deleted&&!order.admin_archived_at&&!order.cashier_shift_id&&!order.invoice_generated&&!order.invoice_printed_at&&
  !order.razorpay_payment_id&&!order.razorpay_order_id&&
  String(order.payment_method).toLowerCase()==='cod'&&['pending','unpaid'].includes(String(order.payment_status).toLowerCase())&&
  ['wallet_applied','offer_discount','coupon_discount','points_discount','manual_discount_value','packaging_charge','round_off','igst_amount']
    .every(k=>Number(order[k]??0)===0)&&Array.isArray(order.items)&&(order.items.length>1||Number(order.items[0]?.quantity)>1)&&
  order.items.every(line=>Number(line?.combo_discount??0)===0));
}
export function itemShortageArgs(order,item,qty){
 if(!numericId(order?.id)||!numericId(item?.product_id)||!order.updated_at||
    !/^[1-9]\d{0,5}$/.test(String(qty))||!(Number(qty)<=Number(item.quantity)-(order.items?.length===1?1:0)))
  throw new Error('Enter a whole quantity still on this item.');
 return {p_order_id:order.id,p_product_id:item.product_id,p_qty:Number(qty),p_expected_updated_at:order.updated_at,p_apply:false};
}
const fields=['items','updated_at','subtotal','discount','cgst_amount','sgst_amount','total_gst','cess_amount','total','total_amount','amount_due','delivery_charge'];
export function mergeShortageResult(order,data,args){
 if(!data||data.applied!==true||String(data.id)!==String(order.id)||!data.updated_at||
   data.updated_at===order.updated_at||data.quantity_cancelled!==args.p_qty||
   !Array.isArray(data.items)||!data.items.length||!fields.every(k=>Object.hasOwn(data,k)))
  throw new Error('Cancellation was not verified. Reopen the order before retrying.');
 return {...order,...Object.fromEntries(fields.map(k=>[k,data[k]]))};
}

const editableStages = new Set(['pending','confirmed','packed']);
const editableRoles = new Set(['super_admin','admin','sales_manager']);
export function canCorrectOrderContact(order,user) {
  if(!order?.id || !editableRoles.has(user?.role) || order.admin_archived_at || order.is_deleted ||
    order.invoice_generated || order.invoice_printed_at ||
    !['pending','unpaid'].includes(String(order.payment_status??'').toLowerCase())) return false;
  return editableStages.has(order.order_status??order.status) && editableStages.has(order.status??order.order_status);
}
export const getOrderContact = order => ({
  name:order.customer_name??'',
  mobile:order.user_mobile||order.customer_phone||'',
  address:order.delivery_address||order.shipping_address||''
});
export function orderContactPayload(order,draft) {
  const original=getOrderContact(order);
  const payload=Object.fromEntries(['name','mobile','address'].map(k=>[k,
    draft[k]===original[k]?original[k]:String(draft[k]??'').trim()]));
  if(payload.name!==original.name && (!payload.name||payload.name.length>100||/[\x00-\x1F\x7F]/.test(payload.name)))
    throw new Error('Enter a valid customer name (1–100 characters).');
  if(payload.mobile!==original.mobile && !/^(\+91[ -]?)?[6-9][0-9]{9}$/.test(payload.mobile))
    throw new Error('Enter a valid Indian mobile number.');
  if(payload.address!==original.address && (!payload.address||payload.address.length>500||!/^[1-9][0-9]{5}$/.test(order.pincode??'')))
    throw new Error('Address corrections require an existing pincode and 1–500 characters.');
  return payload;
}
const contactColumns=['updated_at','customer_name','user_mobile','customer_phone','delivery_address','shipping_address'];
export function mergeConfirmedContact(order,server) {
  if(!server || String(order.id)!==String(server.id) || !contactColumns.every(key=>Object.hasOwn(server,key)))
    throw new Error('The server did not confirm the correction. Refresh Orders before trying again.');
  return {...order,...Object.fromEntries(contactColumns.map(key=>[key,server[key]]))};
}

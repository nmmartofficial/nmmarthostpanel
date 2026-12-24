import { readSavedBills } from '../features/pos/savedBills.js';

const tokenPattern = /^[0-9a-f]{64}$/;
const scope = user => ({p_tenant_id:user?.tenant_id,p_company_code:user?.company_code});
async function rpc(db,name,args) {
  const {data,error}=await db.rpc(name,args);
  if(error) throw new Error(error.message==='DIGITAL_BILL_INCOMPLETE'
    ? 'Saved bill has incomplete item details.'
    : 'The saved bill service could not complete this request.');
  return data;
}
export function makeDigitalBillUrl(origin,token) {
  if (!tokenPattern.test(token)) throw new Error('The link was not confirmed.');
  const url = new URL('/bill/view',origin);
  if (url.protocol!=='https:' && !(url.protocol==='http:' && url.hostname==='localhost')) throw new Error('Bill links require HTTPS.');
  url.hash='token='+token;
  return url.toString();
}
export const digitalBillToken = hash => {
  const value=new URLSearchParams((hash||'').replace(/^#/,'')).get('token')||'';
  return tokenPattern.test(value)?value:'';
};
function projectInvoice(r) {
  if (!r?.order_number || r.payment_status!=='paid' || !Array.isArray(r.items) || !r.items.length
    || r.total_amount==null || !Number.isFinite(Number(r.total_amount))
    || r.items.some(i=>!i.product_name||i.quantity==null||i.rate==null||i.total==null)) {
    throw new Error('This saved bill has incomplete item or payment details.');
  }
  return {billNumber:r.order_number,createdAt:r.created_at,totalAmount:r.total_amount,subtotal:r.subtotal,
    discount:r.discount,deliveryCharge:r.delivery_charge,roundOff:r.round_off,
    cgstAmount:r.cgst_amount,sgstAmount:r.sgst_amount,igstAmount:r.igst_amount,cessAmount:r.cess_amount,totalGst:r.total_gst,
    sellerGstin:r.pos_seller_gstin,paymentMethod:r.payment_method,paymentStatus:r.payment_status,paidAmount:r.total_amount,
    items:r.items.map(i=>({name:i.product_name,quantity:i.quantity,rate:i.rate,gstPercent:i.gst_percent,gstAmount:i.gst_amount,total:i.total}))};
}
export async function fetchDigitalBills(db,user,query) {
  const {bills,hasMore}=await readSavedBills(db,user,query);
  const rows=bills.length?await rpc(db,'admin_digital_bill_status',{...scope(user),p_order_ids:bills.map(b=>b.id)}):[];
  if(!Array.isArray(rows))throw new Error('Not able to confirm which bills can be shared.');
  const statuses=new Map(rows.map(b=>[String(b.id),b]));
  return {bills:bills.map(b=>{
    const status=statuses.get(String(b.id));
    return {id:String(b.id),billNumber:b.order_number,createdAt:b.created_at,customerMobile:b.customer_mobile,
      totalAmount:b.total_amount,shareStatus:status?.shareStatus||'pending',expiresAt:status?.expiresAt||null,eligible:status?.eligible===true};
  }),hasMore};
}
export async function changeDigitalBill(db,user,id,action,currentToken=null) {
  const r=await rpc(db,'admin_digital_bill_link',{...scope(user),p_order_id:id,p_action:action,p_current_token:currentToken});
  if(String(r?.id)!==String(id) || (action==='issue' && (!tokenPattern.test(r.token)||!r.expiresAt))
    || (action==='mark' && r.status!=='initiated') || (action==='revoke' && r.status!=='revoked')) {
    throw new Error('The requested change was not confirmed; refresh before trying again.');
  }
  return r;
}
export async function loadStaffDigitalInvoice(db,user,id) {
  const r=await rpc(db,'pos_saved_bill_invoice',{...scope(user),p_order_id:id});
  if(String(r?.id)!==String(id))throw new Error('Saved bill not available.');
  return projectInvoice(r);
}
export async function loadPublicDigitalInvoice(db,token) {
  if(!tokenPattern.test(token))return null;
  const r=await rpc(db,'read_digital_bill',{p_token:token});
  return r?.billNumber && Array.isArray(r.items) && r.items.length?r:null;
}

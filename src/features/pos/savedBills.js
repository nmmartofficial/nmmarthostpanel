import { createPersistedPOSInvoice,attachPaymentReferences } from '../../utils/pos/receiptHelpers.js';

const getScope = user => ({p_tenant_id:user?.tenant_id,p_company_code:user?.company_code});
const call = async (db,name,args) => {
  const {data,error}=await db.rpc(name,args);
  if(error) throw error;
  return data;
};
export function safeBillViewError(error) {
  return {
    POS_BILL_FILTER_INVALID:'Choose valid dates within one year and a search term under 80 characters.',
    POS_BILL_NOT_AVAILABLE:'That saved bill is not available to this login.',
    POS_RETRY_NOT_AUTHORIZED:'This login cannot open saved bills for the selected store.'
  }[error?.message] || 'Could not load saved bills from Supabase. Try Refresh.';
}
export async function readSavedBills(db,user,{from,to,search,before=null}) {
  const rows=await call(db,'pos_saved_bills',{...getScope(user),p_from:from,p_to:to,p_search:search,p_before:before});
  if (!Array.isArray(rows) || rows.some(row => !/^[1-9]\d*$/.test(row.id) || !row.order_number)) {
    throw new Error('Invalid saved bill list');
  }
  return {bills:rows.slice(0,50),hasMore:rows.length>50};
}
export async function readSavedBill(db,user,id) {
  const row=await call(db,'pos_saved_bill_invoice',{...getScope(user),p_order_id:id});
  if (!row || String(id)!==String(row.id)) throw new Error('Invalid saved bill invoice');
  return attachPaymentReferences(db,createPersistedPOSInvoice(row,row.items),user?.tenant_id,user?.company_code);
}

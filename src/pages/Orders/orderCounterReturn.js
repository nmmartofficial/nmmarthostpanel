import { isOnline } from './orderProtection.js';

const returnRoles = new Set(['super_admin','admin','manager']);
const closedStatuses = new Set(['cancelled','canceled','void','voided','returned']);
const normalize = value => String(value ?? '').trim().toLowerCase();
const validId = value => /^[1-9]\d*$/.test(String(value ?? ''));

export function counterReturnAvailability(order, user) {
  if (!validId(user?.tenant_id) || !user?.company_code || !validId(user?.id) ||
      String(order?.tenant_id) !== String(user.tenant_id) || order?.company_code !== user.company_code) {
    return { allowed:false, reason:'Select an order from your active store.' };
  }
  if (normalize(order?.order_type) !== 'pos_counter' || !validId(order?.cashier_admin_user_id) || isOnline(order)) {
    return { allowed:false, reason:'This action is for saved counter bills only. Online and legacy orders are not processed here.' };
  }
  if (!returnRoles.has(normalize(user.role))) return { allowed:false, reason:'Only a manager or admin can accept a counter return.' };
  if (!validId(order.id) || order.is_deleted || order.admin_archived_at || closedStatuses.has(normalize(order.order_status ?? order.status)) ||
      normalize(order.payment_status) !== 'paid') {
    return { allowed:false, reason:'Only active, paid counter bills can be returned here.' };
  }
  return { allowed:true };
}

import { isOnline } from '../../pages/Orders/orderProtection.js';

const pendingStages = new Set(['pending', 'confirmed', 'packed', 'out_for_delivery']);

export function selectCounterOnlineOrders(orders, user) {
  if (!user?.tenant_id || !user?.company_code) return [];
  const seen = new Set();
  return (Array.isArray(orders) ? orders : []).filter(order => {
    if (!order?.id || String(order.tenant_id) !== String(user.tenant_id) ||
        order.company_code !== user.company_code || order.is_deleted ||
        order.admin_archived_at || order.cashier_shift_id ||
        !isOnline(order) ||
        !pendingStages.has(String(order.order_status ?? order.status ?? '').trim().toLowerCase()) ||
        seen.has(String(order.id))) return false;
    seen.add(String(order.id));
    return true;
  }).sort((a,b) => (Date.parse(b.created_at) || 0) - (Date.parse(a.created_at) || 0));
}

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

// The handoff is only a pointer to an existing order, not a checkout token.
const exactOrderId = /^[1-9][0-9]{0,18}$/;

export function counterOrderHandoffHref(ordersPath, orderId) {
  if (typeof ordersPath !== 'string' || !/^\/(?:[A-Za-z0-9_%.-]+\/)?orders$/.test(ordersPath) ||
      (typeof orderId === 'number' && !Number.isSafeInteger(orderId)) ||
      !exactOrderId.test(String(orderId ?? ''))) return null;
  return ordersPath + '?counterOrder=' + encodeURIComponent(String(orderId));
}

export function readCounterOrderPointer(search) {
  const ids = new URLSearchParams(search).getAll('counterOrder');
  return ids.length === 1 && exactOrderId.test(ids[0]) ? ids[0] : null;
}

export function findCounterOrderHandoff(orders, user, id) {
  if (!exactOrderId.test(String(id ?? ''))) return null;
  return selectCounterOnlineOrders(orders, user).find(order =>
    (typeof order.id !== 'number' || Number.isSafeInteger(order.id)) && String(order.id) === id) ?? null;
}

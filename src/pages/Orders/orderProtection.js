export const isOnline = order => Boolean(order?.customer_id && (order.idempotency_payload_hash || order.idempotency_key || order.shipping_address));
export const canArchive = order => Boolean(order.admin_archived_at) || ['cancelled','delivered','returned'].includes(order.order_status);
export function statusOptions(order) {
  const stages = ['pending','confirmed','packed','out_for_delivery','delivered'];
  const current = order.order_status ?? order.status ?? 'pending';
  if (!order.customer_id) return [...stages, 'cancelled','returned'];
  const index = stages.indexOf(current);
  if (index < 0 || index === 4) return [current];
  const values = stages.slice(index);
  if (index < 3 && order.idempotency_payload_hash && ['pending','unpaid'].includes(order.payment_status ?? 'pending') &&
      !order.razorpay_order_id && !order.razorpay_payment_id) values.push('cancelled');
  return values;
}

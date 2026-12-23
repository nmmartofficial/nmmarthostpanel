import { readSavedBill } from '../../features/pos/savedBills.js';
import { isOnline } from './orderProtection.js';

const validId = value => /^[1-9]\d*$/.test(String(value ?? ''));

export function isSavedCounterReceipt(order) {
  return order?.order_type === 'pos_counter' && order.payment_status === 'paid' &&
    validId(order.cashier_admin_user_id) && !isOnline(order);
}

export async function readOrderCounterReceipt(db, user, order) {
  if (!isSavedCounterReceipt(order) || !validId(order.id) || !validId(user?.tenant_id) ||
      String(order.tenant_id) !== String(user.tenant_id) || !user.company_code || order.company_code !== user.company_code) {
    throw new Error('Receipt does not belong to the active store');
  }
  const invoice = await readSavedBill(db, user, order.id);
  if (invoice.order_number !== order.order_number) throw new Error('Saved bill number did not match');
  return invoice;
}

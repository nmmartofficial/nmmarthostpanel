export function canUseRetsolDirect(currentUser, flag = import.meta.env?.VITE_RETSOL_DIRECT_PRINT) {
  return String(currentUser?.tenant_id) === '1' && currentUser?.company_code === 'NMM001' && flag !== 'false';
}
export function matchesSavedPrintReceipt(invoice, expectedId, expectedNumber) {
  return expectedId != null && invoice?.id != null && String(invoice.id) === String(expectedId) &&
    Boolean(invoice.order_number) && (expectedNumber == null || invoice.order_number === expectedNumber) &&
    invoice.payment_status === 'paid' && Array.isArray(invoice.items) && invoice.items.length > 0;
}

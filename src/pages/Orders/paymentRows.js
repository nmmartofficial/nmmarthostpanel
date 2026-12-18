function cents(value) {
  if (!['number', 'string'].includes(typeof value) || !String(value).trim()) return null;
  const n = Number(value);
  const result = Math.round(n * 100);
  return n >= 0 && Number.isSafeInteger(result) && Math.abs(n * 100 - result) < 1e-6 ? result : null;
}

// Never infer payment success from order creation or an amount_due of zero.
export function paymentRows(order) {
  if (!order) return [];
  const status = String(order.payment_status || 'unknown').trim().toLowerCase();
  const state = String(order.order_status || order.status || '').trim().toLowerCase();
  const rows = [['Payment status', status]];
  const total = cents(order.total_amount ?? order.total);
  const wallet = cents(order.wallet_applied);
  const due = cents(order.amount_due);
  if (total === null || wallet === null || due === null || wallet + due !== total ||
      (order.total != null && cents(order.total) !== total)) {
    rows.push(['Amounts', 'Verify payment details']);
    return rows;
  }
  if (wallet > 0) rows.push(['Wallet applied', '₹' + (wallet / 100).toFixed(2)]);
  if (['cancelled', 'canceled', 'returned', 'refunded', 'rejected'].includes(state)) {
    rows.push(['Order status', state]);
  } else if (status === 'paid') {
    rows.push(['Amount paid incl. wallet', '₹' + (total / 100).toFixed(2)]);
  } else if (status === 'pending') {
    rows.push(['After wallet (pending)', '₹' + (due / 100).toFixed(2)]);
  }
  return rows;
}

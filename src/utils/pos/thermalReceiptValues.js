export const receiptNumber = value => {
  if (!['number', 'string'].includes(typeof value) || String(value).trim() === '') return null;
  const amount = Number(value);
  return Number.isFinite(amount) ? amount : null;
};

export function savedDiscountPercent(line) {
  const amount = receiptNumber(line.discount_amount);
  const qty = receiptNumber(line.quantity ?? line.qty);
  const rate = receiptNumber(line.rate ?? line.price);
  const gross = (qty ?? 0) * (rate ?? 0);
  if (amount != null && amount >= 0 && gross > 0 && amount <= gross) return 100 * amount / gross;
  return receiptNumber(line.discount_percent);
}

export function thermalTenderRows(order) {
  if (order.payment_method === 'credit' && order.payment_status === 'credit') {
    const amount=receiptNumber(order.total_amount);
    if(amount==null || amount<=0)return [];
    const tender=order.receipt?.tenders ?? order.tenders;
    if(!tender)return [];
    const cash=receiptNumber(tender?.cash)??0, upi=receiptNumber(tender?.upi)??0, card=receiptNumber(tender?.card)??0;
    const debt=Math.round((amount-cash-upi-card)*100)/100;
    if(debt<0)return [];
    return [['Cash',cash],['UPI',upi],['Card',card],['Customer udhaar',debt]].filter(([,n])=>n>0);
  }
  const tenders = order.receipt?.tenders ?? order.tenders;
  if (!tenders || typeof tenders !== 'object') return [];
  return [
      ['Cash', tenders.cash], ['UPI', tenders.upi], ['Card', tenders.card], ['Customer wallet',tenders.wallet],
    ['Return store credit', tenders.return_credit], ['Cash tendered', tenders.cash_tendered], ['Change', tenders.cash_change]
  ].flatMap(([label, value]) => {
    const amount = receiptNumber(value);
    return amount != null && amount >= 0 && (amount > 0 || label === 'Change')
      ? [[label, amount]] : [];
  });
}

export function receiptTimestamp(value) {
  const date = new Date(value);
  if (!value || !Number.isFinite(date.getTime())) return null;
  const timeZone = 'Asia/Kolkata';
  return {
    date: new Intl.DateTimeFormat('en-GB', { timeZone }).format(date),
    time: new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hour12: false }).format(date)
  };
}

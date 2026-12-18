export function validSaleRate(rate, mrp) {
  return Number.isFinite(Number(rate)) && Number.isFinite(Number(mrp)) && Number(rate) > 0 && Number(rate) <= Number(mrp);
}

export function appDiscount(row) {
  return Number(row.discount_percent ?? row.discount_pct ?? row.discperc ?? row.discount ?? 0);
}

export function appPrice(row) {
  const mrp = Number(row.mrp);
  const rate = Number(row.sale_rate ?? row.onlinerate ?? row.online_rate ?? row.retail_rate ?? row.restrate ?? row.selling_price ?? 0);
  const discount = appDiscount(row);
  if (mrp > 0 && discount > 0 && discount < 100 && (!(rate > 0) || rate >= mrp)) {
    return Math.max(0, Math.round(mrp * (1 - discount / 100)));
  }
  return rate > 0 ? rate : mrp > 0 ? mrp : 0;
}

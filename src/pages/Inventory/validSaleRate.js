export function validSaleRate(rate, mrp) {
  return Number.isFinite(Number(rate)) && Number.isFinite(Number(mrp)) && Number(rate) > 0 && Number(rate) <= Number(mrp);
}

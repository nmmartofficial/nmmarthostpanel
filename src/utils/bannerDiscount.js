export const parseBannerDiscount = (mode, input) => {
  if (mode !== 'minimum' && mode !== 'exact') return null;
  const raw = String(input ?? '').trim().replace(/\s*%$/, '');
  if (!/^\d{1,3}(?:\.\d{1,2})?$/.test(raw)) return null;
  const percent = Number(raw);
  return percent > 0 && percent <= 100 ? { mode, percent } : null;
};

export const decodeBannerDiscount = (value) => {
  const parts = String(value ?? '').split(':');
  return parts.length === 2 ? parseBannerDiscount(parts[0], parts[1]) : null;
};

const isValidGst = value =>
  (typeof value === 'number' || (typeof value === 'string' && value.trim())) &&
  Number.isFinite(Number(value)) && Number(value) >= 0;

export const countBannerDiscountMatches = (products, rule) => {
  if (!rule) return 0;
  return products.filter(product => {
    if (!product.is_active || product.is_deleted === true ||
      !(Number(product.stock ?? product.opstock ?? product.opening_stock ?? 0) > 0)) return false;
    if (![product.hsn_code, product.hsncode].some(value =>
      String(value ?? '').trim() && !/^(?:0+|null|undefined|n\/a|na|none|-+)$/i.test(String(value).trim()))) return false;
    if (![product.gst_percent, product.gst_pct, product.gst].some(isValidGst)) return false;
    const mrp = Number(product.mrp ?? 0);
    const stored = Number(product.sale_rate ?? product.onlinerate ?? product.online_rate ??
      product.retail_rate ?? product.restrate ?? product.selling_price ?? 0);
    const discount = Number(product.discount_percent ?? product.discount_pct ?? product.discperc ?? product.discount ?? 0);
    const sale = Number.isFinite(discount) && discount > 0 && discount < 100 &&
      (!Number.isFinite(stored) || stored <= 0 || stored >= mrp)
      ? Math.round(mrp * (1 - discount / 100))
      : Number.isFinite(stored) && stored > 0 ? stored : mrp;
    if (!Number.isFinite(mrp) || !(sale > 0 && sale < mrp)) return false;
    const actual = (mrp - sale) * 100 / mrp;
    return rule.mode === 'exact'
      ? Math.round(actual * 100) === Math.round(rule.percent * 100)
      : actual + 1e-9 >= rule.percent;
  }).length;
};

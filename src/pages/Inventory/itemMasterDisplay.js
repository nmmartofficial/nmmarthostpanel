export function firstStoredNumber(...values) {
  for (const value of values) {
    if ((typeof value !== 'number' && typeof value !== 'string') || String(value).trim() === '') continue;
    const number = Number(value);
    if (Number.isFinite(number)) return number;
  }
  return null;
}

const firstStoredText = (...values) => values
  .find(value => typeof value === 'string' && value.trim().length > 0)?.trim() ?? null;

const exactId = value => value != null && /^\d+$/.test(String(value).trim()) ? String(value).trim().replace(/^0+(?=\d)/, '') : null;

function masterName(masterRows, ids) {
  for (const id of ids) {
    const key = exactId(id);
    if (key === null) continue;
    const row = masterRows.find(candidate => exactId(candidate.id) === key);
    const name = firstStoredText(row?.name,row?.brand_name,row?.category_name,row?.subcategory_name);
    if (name) return name;
  }
  return null;
}

export function itemMasterBrand(product, brands = []) {
  const label = masterName(brands ?? [], [product?.brand_id,product?.brandId,product?.brandcode,product?.brand_code]);
  if (label) return label;
  return firstStoredText(...[product?.brand_name,product?.brand,product?.brandName,product?.brandcode,product?.brand_code]
    .filter(value => exactId(value) === null)) ?? '—';
}

export function itemMasterCategory(product, categories = []) {
  return masterName(categories ?? [], [product?.category_id,product?.main_category_id])
    ?? firstStoredText(product?.category_name,product?.itc,product?.item_category) ?? '—';
}

export function itemMasterSubcategory(product, subcategories = []) {
  return masterName(subcategories ?? [], [product?.subcategory_id,product?.sub_category_id])
    ?? firstStoredText(product?.subcategory_name,product?.sub_category_name) ?? '—';
}

export function itemMasterStoredValues(product = {}, showCosts = false) {
  return {
    name: firstStoredText(product.name,product.itname,product.item_name) ?? '—',
    hsn: firstStoredText(product.hsn_code,product.hsncode),
    // Live AppHost rows use gst_percent; legacy gst can contain a stale default 0.
    gst: firstStoredNumber(product.gst_percent,product.gst_pct,product.gst),
    discount: firstStoredNumber(product.discount_percent,product.discount_pct,product.discperc,product.discount),
    stock: firstStoredNumber(product.stock),
    purchaseRate: showCosts ? firstStoredNumber(product.purchase_rate,product.purcrate) : null
  };
}

export function itemMasterPurchaseValue(product,showCosts) {
  const {stock,purchaseRate}=itemMasterStoredValues(product,showCosts);
  return stock==null||purchaseRate==null ? null : stock*purchaseRate;
}

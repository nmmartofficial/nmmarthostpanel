import { filterRowsToCurrentStore } from './analyticsHelpers.js';

const clean = value => String(value ?? '').trim();
const numeric = value => clean(value) && Number.isFinite(Number(value)) ? Number(value) : null;
export const needsPosCessReview = item => [item?.cess_percent,item?.cess,item?.cess_pct].some(v=>(numeric(v)??0)!==0);
export const taxReviewItemName = item => clean(item?.name) || clean(item?.itname) || `Product #${item?.id ?? '?'}`;

export function catalogTaxReview(products, currentUser) {
  return filterRowsToCurrentStore(products, currentUser)
    .filter(item => item.is_active === true && item.is_deleted !== true)
    .map(item => {
      const hsn = clean(item.hsn_code);
      const legacyHsn = clean(item.hsncode);
      const gst = numeric(item.gst_percent);
      const legacyGst = numeric(item.gst);
      const reasons = [];
      if (needsPosCessReview(item)) reasons.push('Configured CESS · verify supplier documents');
      if (!hsn && !legacyHsn) reasons.push('HSN missing');
      if (hsn && legacyHsn && hsn !== legacyHsn) reasons.push('HSN values differ');
      return { id: item.id, name: taxReviewItemName(item), barcode: clean(item.barcode),
        hsn, legacyHsn, gst, legacyGst, cess: numeric(item.cess_percent), legacyCess: numeric(item.cess), reasons };
    })
    .filter(item => item.reasons.length > 0)
    .sort((a, b) => a.name.localeCompare(b.name));
}

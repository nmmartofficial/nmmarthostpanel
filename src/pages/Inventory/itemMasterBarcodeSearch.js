// A USB keyboard-wedge is indistinguishable from typing unless it sends a suffix
// or emits a fast uninterrupted burst. Auto-submit only a known complete barcode.
const digits = /^\d+$/;
const MAX_GAP_MS = 38;
export const SCAN_PAUSE_MS = 95;
export const normalizeItemBarcode = value => String(value ?? '').trim().toLowerCase();

export function waitForItemSearchEnter(value, knownBarcodes) {
  const term = normalizeItemBarcode(value);
  return digits.test(term) || (term !== '' && knownBarcodes.has(term));
}

export function isItemScannerBurst(value, keys, knownBarcodes) {
  const code = normalizeItemBarcode(value);
  if (code.length < 6 || keys.length !== code.length || !knownBarcodes.has(code)) return false;
  return keys.every(({key,time}, index) => key.toLowerCase() === code[index] &&
    (index === 0 || time >= keys[index - 1].time && time - keys[index - 1].time <= MAX_GAP_MS));
}

export function matchesCounterItemSearch(product, value, knownBarcode) {
  const term = normalizeItemBarcode(value);
  const barcode = normalizeItemBarcode(product.barcode);
  const code = normalizeItemBarcode(product.item_code ?? product.sku);
  const hsn = normalizeItemBarcode(product.hsn_code || product.hsncode);
  const name = normalizeItemBarcode(product.itname || product.name);
  if (knownBarcode) return barcode === term;
  if (digits.test(term)) return [barcode,code,hsn].includes(term);
  return [name,barcode,code,hsn].some(field=>field.includes(term));
}

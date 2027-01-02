export const ITEM_MASTER_IMPORT_MODES = Object.freeze([
  ['App Without Op', 'App import without opening stock is not connected.'],
  ['App', 'App import rules are not connected.'],
  ['Update Brand', 'Brand-only imports are not connected.'],
  ['Import Opening', 'Opening stock import is not connected.'],
  ['Import By Name', 'Name-based import is not connected.'],
  ['Import By Barcode', null],
  ['Update BSP', 'BSP-only import is not connected.']
]);

export function validateItemBarcodeImport(rows) {
  if (!Array.isArray(rows) || !rows.length) throw new Error('No item rows were found.');
  const seen = new Set();
  for (const [index,row] of rows.entries()) {
    const barcode = String(row.barcode ?? '').trim();
    if (!barcode || /^\d+(?:\.\d+)?e[+-]\d+$/i.test(barcode)) {
      throw new Error(`Row ${index + 2}: add a barcode as Excel Text, not scientific notation.`);
    }
    if (!String(row.name ?? row.itname ?? '').trim()) {
      throw new Error(`Row ${index + 2}: item name is required.`);
    }
    const key=barcode.toLowerCase();
    if (seen.has(key)) throw new Error(`Row ${index + 2}: duplicate barcode in this file.`);
    seen.add(key);
  }
  return rows.length;
}

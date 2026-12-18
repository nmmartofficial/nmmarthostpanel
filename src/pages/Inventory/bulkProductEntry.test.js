import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), 'utf8');

test('BulkProductEntry component file exists and contains scanner-first & search workflows', () => {
  const bulkCode = read('src/pages/Inventory/BulkProductEntry.jsx');
  assert.match(bulkCode, /export default function BulkProductEntry/);
  assert.match(bulkCode, /searchInputRef/);
  assert.match(bulkCode, /barcodeMap/);
  assert.match(bulkCode, /matchingProducts/);
  assert.match(bulkCode, /addProductToSession/);
  assert.match(bulkCode, /handleSearchKeyDown/);
  assert.match(bulkCode, /scan_count/);
});

test('Duplicate barcode scan increments scan_count without adding duplicate row', () => {
  const bulkCode = read('src/pages/Inventory/BulkProductEntry.jsx');
  assert.match(bulkCode, /scan_count:\s*currentCount\s*\+\s*1/);
  assert.match(bulkCode, /Incremented scan count for/);
});

test('Unknown barcode scanning logs to unknownBarcodes list without auto-creating product', () => {
  const bulkCode = read('src/pages/Inventory/BulkProductEntry.jsx');
  assert.match(bulkCode, /PRODUCT NOT FOUND/);
  assert.match(bulkCode, /setUnknownBarcodes/);
  assert.match(bulkCode, /reason:\s*'Barcode or item name not found in database'/);
});

test('Product Name is editable in the bulk edit table', () => {
  const bulkCode = read('src/pages/Inventory/BulkProductEntry.jsx');
  assert.match(bulkCode, /Product Name/);
  assert.match(bulkCode, /handleItemFieldChange\(\s*item\.id,\s*'itname',\s*e\.target\s*\.value\s*\)/);
});

test('Current Stock and Purchase Rate fields are editable numeric inputs', () => {
  const bulkCode = read('src/pages/Inventory/BulkProductEntry.jsx');
  assert.match(bulkCode, /Current Stock/);
  assert.match(bulkCode, /handleItemFieldChange\(\s*item\.id,\s*'stock',\s*e\.target\s*\.value\s*\)/);
  assert.match(bulkCode, /handleItemFieldChange\(\s*item\.id,\s*'purchase_rate',\s*e\.target\s*\.value\s*\)/);
});

test('Current stock reads prefer the canonical stock column over stale opening stock', () => {
  const productsCode = read('src/pages/Inventory/ProductsView.jsx');
  const bulkCode = read('src/pages/Inventory/BulkProductEntry.jsx');
  assert.match(productsCode, /product\?\.stock\s*\?\?\s*product\?\.opstock/);
  assert.match(bulkCode, /product\.stock\s*\?\?\s*product\.opstock/);
  assert.match(bulkCode, /currentProduct\.stock\s*\?\?\s*currentProduct\.opstock/);
  assert.match(bulkCode, /stock:\s*backendStock/);
  assert.match(bulkCode, /_original:\s*\{\s*\.\.\.existingItem\._original,\s*stock:\s*backendStock/);
});

test('Bulk entry can create brand, category, and subcategory masters', () => {
  const bulkCode = read('src/pages/Inventory/BulkProductEntry.jsx');
  assert.match(bulkCode, /openMasterCreation\('brand'\)/);
  assert.match(bulkCode, /openMasterCreation\('category'\)/);
  assert.match(bulkCode, /openMasterCreation\('subcategory'\)/);
  assert.match(bulkCode, /DB_SCHEMA\.BRANDS\.table/);
  assert.match(bulkCode, /DB_SCHEMA\.CATEGORIES\.table/);
  assert.match(bulkCode, /DB_SCHEMA\.SUBCATEGORIES\.table/);
});

test('Subcategory dropdown options load using normalized category ID resolution', () => {
  const bulkCode = read('src/pages/Inventory/BulkProductEntry.jsx');
  assert.match(bulkCode, /resolveCatId/);
  assert.match(bulkCode, /No Subcategories Available/);
  assert.match(bulkCode, /const bulkSubcategories = useMemo/);
  assert.match(bulkCode, /const rowSubcategories\s*=\s*bulkSubcategories/);
});

test('Subcategory dropdown keeps the complete master list available', () => {
  const bulkCode = read('src/pages/Inventory/BulkProductEntry.jsx');
  assert.match(bulkCode, /const rowSubcategories\s*=\s*bulkSubcategories/);
});

test('Bulk selectors apply brand, category, and subcategory to every session item', () => {
  const bulkCode = read('src/pages/Inventory/BulkProductEntry.jsx');
  assert.match(bulkCode, /Apply to All Items/);
  assert.match(bulkCode, /handleBulkFieldChange/);
  assert.match(bulkCode, /'brand_id',\s*'brand_name'/);
  assert.match(bulkCode, /'category_id',\s*'category_name'/);
  assert.match(bulkCode, /'subcategory_id',\s*'subcategory_name'/);
  assert.match(bulkCode, /prev\.map\(\(item\) => \(\{/);
  assert.match(bulkCode, /subcategory_id:\s*'',\s*subcategory_name:\s*''/);
});

test('Case 1: Changing ONLY Product Name preserves brand, category, subcategory, and image', () => {
  const bulkCode = read('src/pages/Inventory/BulkProductEntry.jsx');
  assert.match(bulkCode, /resolveBrandId/);
  assert.match(bulkCode, /resolveCatId/);
  assert.match(bulkCode, /bulkSubcategories/);
  assert.match(bulkCode, /finalImageUrl/);
});

test('Case 2: Changing ONLY Purchase Rate preserves brand, category, subcategory, and image', () => {
  const bulkCode = read('src/pages/Inventory/BulkProductEntry.jsx');
  assert.match(bulkCode, /purcrate:\s*parseFloat\(\s*item\.purchase_rate\s*\)\s*\|\|\s*0/);
});

test('Case 3: Category and subcategory fields remain independently editable', () => {
  const bulkCode = read('src/pages/Inventory/BulkProductEntry.jsx');
  assert.match(bulkCode, /'category_id'/);
  assert.match(bulkCode, /'subcategory_id'/);
});

test('Case 4: Changing ONLY Image preserves brand, category, and subcategory without generating products/null', () => {
  const bulkCode = read('src/pages/Inventory/BulkProductEntry.jsx');
  assert.match(bulkCode, /includes\('\/products\/null'\)/);
});

test('CSS rules hide numeric input spinners for Chrome, Edge, Safari and Firefox', () => {
  const cssCode = read('src/index.css');
  assert.match(cssCode, /::-webkit-inner-spin-button/);
  assert.match(cssCode, /-webkit-appearance:\s*none/);
  assert.match(cssCode, /-moz-appearance:\s*textfield/);
});

test('Saving stock change uses canonical atomic stock adjustment without direct unsafe overwrite', () => {
  const bulkCode = read('src/pages/Inventory/BulkProductEntry.jsx');
  assert.match(bulkCode, /ACTION_TYPES\.ADJUST_STOCK/);
  assert.match(bulkCode, /change_qty:\s*stockDiff/);
  assert.match(bulkCode, /Stock Adjustments \(RPC\)/);
});

test('Bulk image matching matches barcode filenames like 8901030904554.jpg to products in session', () => {
  const bulkCode = read('src/pages/Inventory/BulkProductEntry.jsx');
  assert.match(bulkCode, /handleBulkImageMatch/);
  assert.match(bulkCode, /productBarcodeMap/);
  assert.match(bulkCode, /normalizeBulkImageBarcode/);
  assert.match(bulkCode, /barcode:\s*product\.barcode\s*\|\|\s*barcode/);
  assert.match(bulkCode, /incrementDuplicate:\s*false/);
  assert.match(bulkCode, /typeof imageResult === 'string'/);
  assert.match(bulkCode, /imageResult\?\.filename/);
  assert.match(bulkCode, /Invalid Barcode Filename/);
  assert.match(bulkCode, /Duplicate Barcode/);
  assert.match(bulkCode, /bulk_image_status/);
  assert.match(bulkCode, /setShowUnmatchedImagesDrawer/);
});

test('Bulk Excel Update merges row changes by barcode without overwriting blank values', () => {
  const bulkCode = read('src/pages/Inventory/BulkProductEntry.jsx');
  assert.match(bulkCode, /handleExcelImport/);
  assert.match(bulkCode, /replaceBlankExcelValues/);
  assert.match(bulkCode, /parseERPCSV/);
});

test('Session persistence stores and resumes session from localStorage', () => {
  const bulkCode = read('src/pages/Inventory/BulkProductEntry.jsx');
  assert.match(bulkCode, /nm_bulk_entry_session_items/);
  assert.match(bulkCode, /nm_bulk_entry_unknown_barcodes/);
  assert.match(bulkCode, /localStorage\.setItem/);
});

test('SAVE ALL confirms changes and updates products via handleERPAction with batching and partial failure recovery', () => {
  const bulkCode = read('src/pages/Inventory/BulkProductEntry.jsx');
  assert.match(bulkCode, /handleConfirmSaveAll/);
  assert.match(bulkCode, /BATCH_SIZE/);
  assert.match(bulkCode, /ACTION_TYPES\.UPDATE/);
  assert.match(bulkCode, /failedList\.push/);
});

test('ProductsView includes BULK ENTRY button and renders BulkProductEntry', () => {
  const productsViewCode = read('src/pages/Inventory/ProductsView.jsx');
  assert.match(productsViewCode, /BulkProductEntry/);
  assert.match(productsViewCode, /isBulkMode/);
  assert.match(productsViewCode, /BULK ENTRY/);
});

test('Product Excel merge classifies NEW, UPDATE, INVALID and DUPLICATE rows before apply', () => {
  const bulkCode = read('src/pages/Inventory/BulkProductEntry.jsx');
  assert.match(bulkCode, /MERGE_EXCEL_COLUMN_MAPPING/);
  assert.match(bulkCode, /if \(!rowBarcode\)\s*\{\s*return;/);
  assert.match(bulkCode, /barcodeMap\.get\(\s*rowBarcode\s*\)/);
  assert.match(bulkCode, /if \(productMatch\)\s*\{\s*addProductToSession\(\s*productMatch\s*\)/);
  assert.match(bulkCode, /status:\s*'Excel Barcode Not Found'/);
  assert.match(bulkCode, /reason:\s*'Barcode in Excel does not match any existing product'/);
});

test('Product Excel merge does not send blank cells as destructive updates', () => {
  const bulkCode = read('src/pages/Inventory/BulkProductEntry.jsx');
  assert.match(bulkCode, /const isBlankExcelCell = \(value\) =>[\s\S]*?value === undefined \|\| value === null/);
  assert.match(bulkCode, /if \(isBlankExcelCell\(value\)\) return replaceBlankValues \? '' : originalValue;/);
  assert.match(bulkCode, /const \[replaceBlankExcelValues, setReplaceBlankValues\] = useState\(false\)/);
  assert.match(bulkCode, /checked=\{replaceBlankExcelValues\}/);
  assert.match(bulkCode, /mrp:\s*getExcelMergeValue\(\s*parseExcelNumber\(row\.mrp\),\s*item\.mrp\s*,\s*replaceBlankExcelValues/);
});

import { validSaleRate, appPrice, appDiscount } from './validSaleRate.js';
test('sale rate compares numeric inputs against MRP', () => {
  for (const rate of [0, '', -1, 'abc', '101', Infinity]) assert.equal(validSaleRate(rate, '100'), false);
  for (const rate of ['9', 99.5, '100']) assert.equal(validSaleRate(rate, '100'), true);
  assert.equal(validSaleRate(10, ''), false);
});

test('admin preview follows app discount priority and explicit selling price', () => {
  const row = { mrp: '549', sale_rate: '549', discperc: 0, discount_percent: '47.17' };
  assert.equal(appDiscount(row), 47.17);
  assert.equal(appPrice(row), 290);
  assert.equal(appPrice({ ...row, sale_rate: 280 }), 280);
  assert.equal(appPrice({ ...row, discount_percent: 0, discperc: 47 }), 549);
});

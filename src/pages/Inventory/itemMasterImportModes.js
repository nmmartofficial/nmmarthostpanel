export const ITEM_MASTER_IMPORT_MODES = Object.freeze([
  ['App Without Op', 'App import without opening stock is not connected.'],
  ['App', 'App import rules are not connected.'],
  ['Update Brand', null],
  ['Import Opening', 'Opening stock import is not connected.'],
  ['Import By Name', null],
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

const text = value => String(value ?? '').trim();
const key = value => text(value).toLowerCase();
const active = record => !['inactive','false','0'].includes(key(record.is_active)) && record.is_deleted !== true;
const same = (left,right) => text(left) === text(right);

export function prepareItemMetadataImport(mode, rows, products, brands) {
  if (!['Update Brand','Import By Name'].includes(mode)) throw new Error('This import mode is not connected.');
  if (!Array.isArray(rows) || !rows.length) throw new Error('The file has no item rows.');
  const byBarcode = new Map(), byName = new Map();
  const add = (index, lookup, value) => {
    if (lookup) index.set(lookup,[...(index.get(lookup)||[]),value]);
  };
  for (const product of products.filter(active)) {
    add(byBarcode,key(product.barcode),product);
    add(byName,key(text(product.itname) || product.name),product);
  }
  const seen = new Set(), updates=[];
  for (const [index,row] of rows.entries()) {
    const rowNumber=index+2;
    const fail=message=>{throw new Error(`Row ${rowNumber}: ${message}`);};
    const isBrand=mode==='Update Brand';
    const lookup=isBrand ? key(row.barcode) : key(text(row.itname) || row.name);
    const matches=(isBrand?byBarcode:byName).get(lookup)||[];
    if (matches.length!==1) fail(matches.length?'Multiple items match; no rows were saved.':'No matching active item.');
    const product=matches[0];
    if (seen.has(String(product.id))) fail('Duplicate item in this file.');
    seen.add(String(product.id));
    if (row.barcode && key(row.barcode)!==key(product.barcode)) fail('Barcode does not match the item name.');
    const patch={};
    const brandId=text(row.brand_id), brandName=text(row.brand_name) || text(row.brandcode);
    if (isBrand || brandId || brandName) {
      const matched=brands.filter(brand=>active(brand) &&
        (brandId ? same(brand.id,brandId) && (!brandName || key(brand.name)===key(brandName))
          : key(brand.name)===key(brandName) || same(brand.id,brandName)));
      if (matched.length!==1 || !text(matched[0].name)) fail('Use one existing active brand name or ID.');
      const brand=matched[0];
      if (!same(product.brand_id,brand.id) || !same(product.brand_name,brand.name) || !same(product.brandcode,brand.name)) {
        Object.assign(patch,{brand_id:brand.id,brand_name:brand.name,brandcode:brand.name});
      }
    }
    if (!isBrand) {
      const print=text(row.print_name) || text(row.itnameprint);
      const description=text(row.description) || text(row.itemdescription);
      const allowed=new Set(['name','itname','barcode','brand_id','brand_name','brandcode','print_name','itnameprint','description','itemdescription']);
      if (Object.keys(row).some(field=>!allowed.has(field) && text(row[field]))) {
        fail('Name import accepts only print name, description and brand. Do not include rates, tax or stock.');
      }
      if (!brandId && !brandName && !print && !description) fail('Include print name, description or brand to change.');
      if (print && (!same(product.print_name,print)||!same(product.itnameprint,print))) {
        Object.assign(patch,{print_name:print,itnameprint:print});
      }
      if (description && (!same(product.description,description)||!same(product.itemdescription,description))) {
        Object.assign(patch,{description,itemdescription:description});
      }
    }
    if (Object.keys(patch).length) updates.push({id:product.id,rowNumber,patch});
  }
  return updates;
}

export async function applyItemMetadataImport(updates, updateItem) {
  let written=0;
  try {
    for (const update of updates) {
      const saved=await updateItem(update.id,update.patch);
      const confirmed=saved && String(saved.id)===String(update.id) &&
        Object.entries(update.patch).every(([field,value])=>same(saved[field],value));
      if (!confirmed) throw new Error('Product update was not confirmed.');
      written++;
    }
    return written;
  } catch {
    const row=updates[written]?.rowNumber;
    throw new Error(`${written} row(s) confirmed. Stopped at file row ${row}. Refresh Item Master before retrying.`);
  }
}

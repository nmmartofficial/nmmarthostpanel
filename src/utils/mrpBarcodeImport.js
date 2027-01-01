import {normalizePrintProduct,validatePrice} from './mrpStripPrinter.js';

export const MAX_BARCODE_IMPORT = 500;
export const MAX_BARCODE_IMPORT_BYTES = 128 * 1024;
const headers = new Set(['barcode','itembarcode','productbarcode','ean','upc']);
const cell = /^(?:"(?:[^"]|"")*"|[^"\n]*)$/;
const codeFormat = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,63}$/;

function splitRecord(line,delimiter) {
 const fields=[];
 let start=0,quoted=false;
 for(let i=0;i<line.length;i++){
   if(line[i]==='"') {
     if(quoted && line[i+1]==='"'){i++;continue;}
     quoted=!quoted;
   } else if(line[i]===delimiter && !quoted){fields.push(line.slice(start,i));start=i+1;}
 }
 fields.push(line.slice(start));
 if(quoted || fields.some(field=>!cell.test(field.trim())))return null;
 return fields.map(field=>{
   const value=field.trim();
   return value.startsWith('"')?value.slice(1,-1).replaceAll('""','"').trim():value;
 });
}

export function parseMrpBarcodeList(source) {
 if(typeof source!=='string'||source.length>MAX_BARCODE_IMPORT_BYTES)throw new Error('Choose a CSV or text list under 128 KB.');
 const raw=source.replace(/^\uFEFF/,'').split(/\r\n|\n|\r/).map((value,i)=>({value,line:i+1})).filter(row=>row.value.trim());
 if(!raw.length)throw new Error('Enter at least one barcode.');
 if(raw.length>MAX_BARCODE_IMPORT+1)throw new Error('Import up to 500 barcodes at a time.');
 const first=raw[0].value;
 const delimiter=['\t',',',';'].find(d=>first.includes(d)) ?? ',';
 const columnName=value=>value.trim().toLowerCase().replace(/[ _-]/g,'');
 const firstRecord=splitRecord(first,delimiter);
 if(!firstRecord)throw new Error('Check the first line of the barcode list.');
 const columns=firstRecord.map((value,i)=>headers.has(columnName(value))?i:-1).filter(i=>i>=0);
 if(columns.length>1 || (!columns.length && firstRecord.length>1))throw new Error('Use one barcode per line or a CSV with one Barcode column.');
 const dataRows=columns.length?raw.slice(1):raw;
 if(dataRows.length>MAX_BARCODE_IMPORT)throw new Error('Import up to 500 barcodes at a time.');
 const seen=new Set(), invalid=[];
 let duplicates=0;
 for(const row of dataRows) {
   const parts=splitRecord(row.value,delimiter);
   const code=parts?.[columns[0]??0];
   if(!code || (!columns.length && parts.length!==1) || !codeFormat.test(code) || /^\d+(?:\.\d+)?e[+-]?\d+$/i.test(code) || /^\d+\.\d+$/.test(code)){
     invalid.push(row.line);
   } else if(seen.has(code))duplicates++;
   else seen.add(code);
 }
 return {barcodes:[...seen],invalid,duplicates};
}

export async function resolveMrpBarcodes(barcodes,lookupBatch,isActive=()=>true) {
 const found=new Map();
 for(let i=0;i<barcodes.length;i+=40){
   const batch=barcodes.slice(i,i+40);
   const rows=await lookupBatch(batch);
   if(!Array.isArray(rows)||rows.length>=1000)throw new Error('Barcode lookup returned too many matches. No labels were added.');
   const allowed=new Set(batch);
   for(const row of rows){
     const code=String(row?.barcode??'');
     if(!allowed.has(code))continue;
     if(!found.has(code))found.set(code,[]);
     found.get(code).push(row);
   }
 }
 const products=[], skipped=[];
 for(const barcode of barcodes) {
   const matches=found.get(barcode)??[];
   const row=matches[0];
   if(matches.length!==1 || !isActive(row) || row?.is_deleted===true){
     skipped.push({barcode,reason:matches.length>1?'Matches more than one product':!matches.length?'Not found':'Inactive item'});continue;
   }
   const product=normalizePrintProduct(row);
   if(product.productId==null||!product.name||!validatePrice(product.mrp)){
     skipped.push({barcode,reason:'Missing product name or valid MRP'});continue;
   }
   products.push(product);
 }
 return {products,skipped};
}

// Re-import refreshes backend label values without increasing copies or erasing manual adjustments.
export function appendImportedMrpItems(queue, products, firstId) {
 const known=new Set(queue.map(item=>String(item.productId)));
 const fresh=new Map(products.map(product=>[String(product.productId),product]));
 let refreshed=false;
 const original=queue.map(item=>{
   const match=fresh.get(String(item.productId));
   if(!match)return item;
   const fields=['name','mrp','salePrice','barcode','packSize'].filter(key=>
     Object.hasOwn(match,key)&&!item.manualOverrides?.[key]&&item[key]!==match[key]);
   if(!fields.length)return item;
   refreshed=true;
   return {...item,...Object.fromEntries(fields.map(key=>[key,match[key]]))};
 });
 const added=[];
 let nextId=firstId;
 for(const product of products){
   const id=String(product.productId);
   if(known.has(id))continue;
   known.add(id);
   added.push({...product,queueId:nextId++,quantity:1,manualOverrides:{},positionXmm:0,positionYmm:0});
 }
 return {queue:added.length?[...original,...added]:refreshed?original:queue,added:added.length,alreadyQueued:products.length-added.length,nextId};
}

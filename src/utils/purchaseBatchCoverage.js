import {dayKey,shiftDay} from './reporting.js';

const nonBlank = value => typeof value === 'string' && value.trim() !== '';
export function batchCoverage(rows) {
  const counts={total:rows.length,documented:0,missingBatch:0,missingExpiry:0};
  for(const row of rows) {
    const batch=nonBlank(row.batch_number), expiry=Boolean(dayKey(row.expiry_date,'Asia/Kolkata'));
    if(batch&&expiry)counts.documented++;
    if(!batch)counts.missingBatch++;
    if(!expiry)counts.missingExpiry++;
  }
  return counts;
}

export function batchPurchaseQuery(client,{tenant,company,range,today,after,limit}) {
  let query=client.from('purchase_items')
    .select('id,purchase_id,quantity,product_name_snapshot,barcode_snapshot,batch_number,expiry_date,created_at')
    .eq('tenant_id',tenant).eq('company_code',company);
  if(range==='received90') {
    query=query.gte('created_at',shiftDay(today,-89)+'T00:00:00+05:30')
      .lt('created_at',shiftDay(today,1)+'T00:00:00+05:30');
  }else{
    const endpoint=shiftDay(today,range==='expired'?-1:Number(range));
    query=query.not('expiry_date','is',null).lte('expiry_date',endpoint);
    if(range!=='expired')query=query.gte('expiry_date',today);
  }
  if(after!=null)query=query.gt('id',after);
  return query.order('id',{ascending:true}).limit(limit);
}

export const batchCountSheetColumns=['Purchase line ID','Purchase ID','Product','Barcode','Batch','Saved expiry date','Received quantity (not current stock)','Observed batch','Observed expiry date','Physical quantity','Counted on','Notes'];
export function batchCountSheetRow(row) {
  return [String(row.id??''),String(row.purchase_id??''),row.product_name_snapshot??'',row.barcode_snapshot??'',
    row.batch_number??'',row.expiry_date??'',row.quantity??'','','','','',''];
}

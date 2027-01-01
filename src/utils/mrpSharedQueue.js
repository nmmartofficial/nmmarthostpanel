const fields=['queueId','productId','name','barcode','packSize','mrp','salePrice','quantity','manualOverrides','positionXmm','positionYmm'];
export const toSharedMrpRows = rows=>rows.map(row=>Object.fromEntries(fields.filter(key=>Object.hasOwn(row,key)).map(key=>[key,row[key]])));

export async function exchangeMrpQueue(db, scope, change) {
 const {data,error}=await db.rpc('mrp_strip_queue_exchange',{
   p_tenant_id:scope.tenantId,p_company_code:scope.companyCode,
   ...(change?{p_expected_revision:change.revision,p_queue:toSharedMrpRows(change.queue)}:{})
 });
 if(error)throw error;
 if(!data||!Array.isArray(data.queue)||!Number.isSafeInteger(data.revision)||data.revision<0||
   typeof data.conflict!=='boolean'||(change&&!data.conflict&&data.revision!==change.revision+1))
   throw Error('Shared queue was not confirmed.');
 return data;
}

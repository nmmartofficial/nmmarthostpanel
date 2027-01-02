import { canManageCounterUnits } from './counterUnitMaster.js';

const uuid=/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
const integerId=/^[1-9]\d*$/;
const input=value=>String(value??'').trim();
const table='pos_item_rate_mappings';
const fields='id,tenant_id,company_code,product_id,tiers,is_active,revision';

export function readRateTiers(rows) {
  if (!Array.isArray(rows) || rows.length>5) throw new Error('Use at most five rate rows.');
  const tiers=[];
  for (const [index,row] of rows.entries()) {
    const q=input(row.qty), r=input(row.rate), d=input(row.discount);
    if (!q&&!r&&!d) continue;
    if (!/^\d{1,6}(?:\.\d{1,3})?$/.test(q)||Number(q)<=0||!/^\d{1,7}(?:\.\d{1,2})?$/.test(r)||
      d&&!/^\d{1,3}(?:\.\d{1,2})?$/.test(d)||Number(d)>100) {
      throw new Error(`Row ${index+1}: enter Qty above zero, a valid rate and discount from 0 to 100%.`);
    }
    const qty=Number(q);
    if (tiers.some(tier=>tier.qty===qty)) throw new Error(`Row ${index+1}: this quantity appears more than once.`);
    tiers.push({qty,rate:Number(r),discount:Number(d||0)});
  }
  if (!tiers.length) throw new Error('Add at least one quantity and rate.');
  return tiers.sort((a,b)=>a.qty-b.qty);
}

export function createPosRateMappingRepository(client,user) {
  if (!canManageCounterUnits(user)) throw new Error('Store administrator access is required.');
  const tenant=String(user.tenant_id), company=String(user.company_code);
  const scope=query=>query.eq('tenant_id',tenant).eq('company_code',company);
  const owns=row=>String(row?.tenant_id)===tenant&&row?.company_code===company;
  const valid=row=>owns(row)&&uuid.test(String(row.id))&&integerId.test(String(row.product_id))&&
    Array.isArray(row.tiers)&&row.tiers.length>0&&Number.isSafeInteger(row.revision)&&row.revision>0;
  const confirm=({data,error})=>{
    if (error?.code==='23505') throw new Error('A saved mapping already exists for this item.');
    if (error) throw error;
    if (!valid(data)) throw new Error('Mapping changed or the update did not complete. Reopen it before retrying.');
    return data;
  };
  const check=row=>{if(!valid(row)||!row.is_active) throw new Error('Select an active mapping from this store.');};
  return {
    async list(){
      const {data,error}=await scope(client.from(table).select(fields)).eq('is_active',true).order('product_id');
      if (error) throw error;
      if (!Array.isArray(data)||data.some(row=>!valid(row))) throw new Error('The store returned invalid mappings.');
      return data;
    },
    async save(product,rows,current){
      const productId=String(product?.id ?? '');
      if (!owns(product)||!integerId.test(productId)) throw new Error('Select an item from this store.');
      const patch={tiers:readRateTiers(rows)};
      if (!current) return confirm(await client.from(table).insert({tenant_id:tenant,company_code:company,product_id:productId,...patch}).select(fields).maybeSingle());
      check(current);
      if (String(current.product_id)!==productId) throw new Error('Create a separate mapping for a different item.');
      return confirm(await scope(client.from(table).update(patch)).eq('id',current.id)
        .eq('revision',current.revision).eq('is_active',true).select(fields).maybeSingle());
    },
    async deactivate(current){
      check(current);
      return confirm(await scope(client.from(table).update({is_active:false})).eq('id',current.id)
        .eq('revision',current.revision).eq('is_active',true).select(fields).maybeSingle());
    }
  };
}

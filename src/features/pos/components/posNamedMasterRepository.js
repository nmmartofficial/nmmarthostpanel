import { canManageCounterUnits, counterUnitName } from './counterUnitMaster.js';

export const NAMED_MASTER_KINDS=Object.freeze(['size','branch','counter','customer_type']);
const table='pos_named_masters';
const projection='id,tenant_id,company_code,kind,name,printer_label,is_active,revision';
const uuid=/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;

export function createPosNamedMasterRepository(client,user,kind) {
  if (!canManageCounterUnits(user) || !NAMED_MASTER_KINDS.includes(kind)) throw new Error('Store administrator access is required.');
  const tenant=String(user.tenant_id), company=String(user.company_code);
  const scope=query=>query.eq('tenant_id',tenant).eq('company_code',company).eq('kind',kind);
  const owned=row=>String(row?.tenant_id)===tenant && row?.company_code===company && row?.kind===kind &&
    uuid.test(String(row.id)) && Number.isSafeInteger(row.revision) && row.revision>0;
  const confirm=({data,error})=>{
    if (error?.code==='23505') throw new Error('This name already exists in this master.');
    if (error) throw error;
    if (!owned(data)) throw new Error('The record changed or the store did not confirm it. Reopen this window and retry.');
    return {...data,printer_to:data.printer_label};
  };
  return {
    async list(){
      const {data,error}=await scope(client.from(table).select(projection)).order('name');
      if (error) throw error;
      if (!Array.isArray(data)||data.some(row=>!owned(row))) throw new Error('The store did not return valid master records.');
      return data.map(row=>({...row,printer_to:row.printer_label}));
    },
    async save(value,current,printerLabel){
      const name=counterUnitName(value,[],null);
      const label=String(printerLabel??'').trim()||null;
      if (label && (kind!=='counter'||label.length>120||[...label].some(c=>c.charCodeAt(0)<32||c.charCodeAt(0)===127))) throw new Error('Enter a valid printer label.');
      const patch={name,printer_label:label};
      if (!current) return confirm(await client.from(table).insert({tenant_id:tenant,company_code:company,kind,...patch}).select(projection).maybeSingle());
      if (!owned(current)||!current.is_active) throw new Error('This record is not an active record for the current store.');
      return confirm(await scope(client.from(table).update(patch)).eq('id',current.id)
        .eq('revision',current.revision).eq('is_active',true).select(projection).maybeSingle());
    },
    async deactivate(current){
      if (!owned(current)||!current.is_active) throw new Error('This record is not an active record for the current store.');
      return confirm(await scope(client.from(table).update({is_active:false})).eq('id',current.id)
        .eq('revision',current.revision).eq('is_active',true).select(projection).maybeSingle());
    }
  };
}

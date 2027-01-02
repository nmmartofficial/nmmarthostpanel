import { areInventoryRecordsEqual } from './inventorySync.js';

const fields=['purchase_rate','purcrate','cost_price'];
export const canReadProductCosts=user=>['admin','super_admin'].includes(String(user?.role||'').toLowerCase());
export function withoutProductCosts(product) {
  const copy={...product};
  for(const field of fields) delete copy[field];
  return copy;
}
export async function fillProductCosts(db,products,{tenantId,companyCode,user}) {
  if(!canReadProductCosts(user)) return products.map(withoutProductCosts);
  if(String(tenantId)!=='1'||companyCode!=='NMM001') return products;
  if(!products.length)return products;
  const map=new Map();
  for(let i=0;i<products.length;i+=500){
    const ids=products.slice(i,i+500).map(p=>String(p.id));
    const {data,error}=await db.rpc('nm_admin_product_costs',{p_tenant:tenantId,p_company:companyCode,p_ids:ids});
    if(error){
      // New app remains functional before the stage-two migration.
      if(i===0 && error.code==='PGRST202')return products;
      throw error;
    }
    if(!Array.isArray(data))throw new Error('Invalid protected cost response.');
    for(const row of data){
      if(!ids.includes(String(row.id))||map.has(String(row.id)))throw new Error('Unexpected protected cost row.');
      map.set(String(row.id),{purchase_rate:row.purchase_rate,purcrate:row.purcrate,cost_price:row.cost_price});
    }
  }
  return products.map(p=>({...withoutProductCosts(p),...map.get(String(p.id))}));
}
// previousHydrated is session-local, already authorized, and never persisted.
export async function refreshChangedProductCosts(products,previousHydrated,fillCosts) {
  const byId=new Map(previousHydrated.map(row=>[String(row.id),row]));
  const changed=[];
  const merged=products.map(row=>{
    const previous=byId.get(String(row.id));
    if(previous && areInventoryRecordsEqual(withoutProductCosts(previous),withoutProductCosts(row))) return previous;
    changed.push(row);
    return null;
  });
  if(!changed.length) return merged.every((row,index)=>row===previousHydrated[index]) &&
    merged.length===previousHydrated.length ? previousHydrated : merged;
  const hydrated=await fillCosts(changed);
  if(!Array.isArray(hydrated) || hydrated.length!==changed.length ||
    hydrated.some((row,index)=>String(row.id)!==String(changed[index].id))) {
    throw new Error('Invalid changed product cost response.');
  }
  let index=0;
  return merged.map(row=>row ?? hydrated[index++]);
}
export const setProductCostWriteVersion=(query,table)=>table==='products' && typeof query.setHeader==='function'
  ? query.setHeader('X-Client-Info','nm-private-cost-v1') : query;

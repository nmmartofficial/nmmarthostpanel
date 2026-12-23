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
export const setProductCostWriteVersion=(query,table)=>table==='products' && typeof query.setHeader==='function'
  ? query.setHeader('X-Client-Info','nm-private-cost-v1') : query;

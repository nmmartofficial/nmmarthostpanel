import { isEligiblePaidSale } from './analyticsHelpers.js';

export function activeTiers(rows) {
  return rows.filter(t=>t.is_active!==false).map(t=>({
    ...t,minPoints:Number(t.min_points),discount:Number(t.cashback_percent),
    bg:'bg-blue-50',border:'border-blue-100',color:'text-blue-800'
  })).sort((a,b)=>a.minPoints-b.minPoints);
}

export function tierAt(tiers, points) {
  return tiers.find(t=>points>=t.minPoints && (t.max_points==null || points<=Number(t.max_points)));
}

export function loyaltyRows(balances,users,orders,tiers) {
  const accounts = new Map(users.map(u=>[String(u.id),u]));
  const sales = new Map();
  for (const order of orders) {
    if (!isEligiblePaidSale(order) || order.user_id==null || order.is_deleted) continue;
    const key=String(order.user_id);
    const row=sales.get(key) ?? {totalSpent:0,orderCount:0};
    row.totalSpent+=Number(order.total_amount)||0;
    row.orderCount++;
    sales.set(key,row);
  }
  return balances.filter(row=>row.is_active!==false).map(row=>{
    const user=accounts.get(String(row.user_id));
    const points=Number(row.points);
    const tier=tiers.find(t=>String(t.id)===String(row.tier_id)) ?? tierAt(tiers,points);
    return {...row,customer_name:user?.name || 'Unlinked customer',user_mobile:String(user?.phone||''),
      total_points:points,tier:tier ?? {name:'Unassigned',bg:'bg-slate-100',color:'text-slate-700'},
      ...(sales.get(String(row.user_id)) ?? {totalSpent:0,orderCount:0})};
  });
}

export async function saveBalance(client,store,users,tiers,editing,form) {
  const points=Number(form.total_points);
  if (!store?.tenant_id || !store.company_code) throw Error('Select a store first.');
  if (!String(form.total_points ?? '').trim() || !Number.isSafeInteger(points) || points<0)
    throw Error('Enter a whole number of points, zero or more.');
  const mobile=String(form.user_mobile).trim();
  const matches=users.filter(u=>u.is_active!==false && String(u.tenant_id)===String(store.tenant_id)
    && u.company_code===store.company_code && (editing ? String(u.id)===String(editing.user_id) :
      mobile && String(u.phone).trim()===mobile));
  if (matches.length!==1) throw Error('Select a unique active customer using their registered phone.');
  const user_id=matches[0].id;
  const tier=tierAt(tiers,points);
  if (!tier) throw Error('This balance has no matching active tier.');
  const payload={points,tier_id:tier.id};
  const table=client.from('customer_loyalty');
  const request=editing ? table.update(payload).eq('id',editing.id).eq('user_id',user_id)
    .eq('tenant_id',store.tenant_id).eq('company_code',store.company_code)
    .eq('points',editing.points).eq('is_active',true)
    : table.insert({...payload,user_id,tenant_id:store.tenant_id,company_code:store.company_code});
  const {data,error}=await request.select('id,points,user_id,tier_id').maybeSingle();
  if(error || !data?.id || Number(data.points)!==points || String(data.user_id)!==String(user_id)
    || String(data.tier_id)!==String(tier.id)) throw Error('Balance not confirmed. Reload before retrying.');
}

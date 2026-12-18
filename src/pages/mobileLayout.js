export const labels = {
  "hero": "Banner slider",
  "categories": "Shop by Category",
  "brands": "Shop by Brand",
  "deals": "Top Deals",
  "bestsellers": "Best Sellers / Store Picks",
  "promo": "Special offer banner",
  "new": "New Arrivals",
  "budget": "Budget Store",
  "recommended": "Based on Your Views / Store Recommendations",
  "recent": "Recently Viewed",
  "all": "All Products",
  "footer": "Store footer"
};
export const defaults = Object.keys(labels);
export function moveSection(items, index, delta) {
  const next = [...items];
  if (index + delta < 0 || index + delta >= items.length) return next;
  const [item] = next.splice(index,1);
  next.splice(index + delta,0,item);
  return next;
}
export function isLayout(value) {
  return Array.isArray(value?.sections) && value.sections.length === defaults.length &&
    defaults.every(k => value.sections.includes(k)) && Array.isArray(value.hidden) &&
    new Set(value.hidden).size === value.hidden.length && value.hidden.length < defaults.length && value.hidden.every(k => defaults.includes(k));
}

export function sameLayout(a,b) {
  return isLayout(a) && isLayout(b) && a.sections.every((key,i)=>key===b.sections[i])
    && a.hidden.length===b.hidden.length && a.hidden.every(key=>b.hidden.includes(key));
}

export async function loadLayout(client,tenant,company) {
  if (!tenant || !company) throw Error('Missing store');
  const {data,error} = await client.from('home_config').select('value')
    .eq('key','mobile_home_v1').eq('tenant_id',tenant).eq('company_code',company)
    .eq('is_active',true).maybeSingle();
  if (error || (data && !isLayout(data.value))) throw Error('Cannot load layout');
  return data?.value ?? null;
}

export async function saveLayout(client,tenant,company,baseline,next) {
  if (!isLayout(next)) throw Error('Invalid layout');
  const latest=await loadLayout(client,tenant,company);
  if (latest || baseline) {
    if (!sameLayout(latest,baseline)) throw Error('conflict');
  }
  const {data,error}=await client.rpc('save_mobile_home',{
    p_tenant:tenant,p_company:company,p_sections:next.sections,p_hidden:next.hidden
  });
  if (error || !sameLayout(data,next) || !sameLayout(await loadLayout(client,tenant,company),next))
    throw Error('Save not confirmed');
  return data;
}

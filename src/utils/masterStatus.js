export function masterStatusField(record) {
  if (typeof record?.is_active === 'boolean') return 'is_active';
  if (typeof record?.is_allowed === 'boolean') return 'is_allowed';
  return null;
}
export function selectedMasterStatusRows(records, ids) {
  const byId=new Map(records.map(row=>[String(row.id),row]));
  const rows=ids.map(id=>byId.get(String(id)));
  return rows.length && rows.every(masterStatusField) ? rows : [];
}
export function confirmedMasterStatus(result, id, field, status) {
  const row=Array.isArray(result?.data) && result.data.length===1 ? result.data[0] : result?.data;
  return result?.success===true && row!=null && String(row.id)===String(id) && row[field]===status;
}
export function canChangeMainCategory(user) {
  return ['super_admin','admin','inventory_head','inventory','inventory_manager','stock_manager','store_manager','purchase_manager'].includes(user?.role);
}
export function mainCategoryMatches(record, filter) {
  if(record?.is_deleted===true) return false;
  return filter==='all' || (filter==='inactive' ? record?.is_active===false : record?.is_active!==false);
}
export function confirmedCategoryImpact(snapshot,id,active) {
  return snapshot!=null && String(snapshot.id)===String(id) && typeof snapshot.active==='boolean'
    && (active===undefined || snapshot.active===active)
    && [snapshot.products,snapshot.subcategories].every(group=>Number.isSafeInteger(group?.count)&&group.count>=0&&Array.isArray(group.names));
}

const nameOf = value => String(value ?? '').trim().toLowerCase();
export const counterUnitActive = row => row?.is_deleted !== true &&
  !['false','0','inactive','disabled'].includes(nameOf(row?.is_active));

export const canManageCounterUnits = user => ['admin','super_admin'].includes(nameOf(user?.role)) &&
  /^[1-9]\d*$/.test(String(user?.tenant_id ?? '')) && Boolean(String(user?.company_code ?? '').trim()) &&
  user?.is_active !== false && !['inactive','disabled','suspended'].includes(nameOf(user?.status));

export function counterUnitName(value, rows, current) {
  const name=String(value ?? '').trim().replace(/\s+/g,' ');
  if (!name || name.length>40 || [...name].some(char=>char.charCodeAt(0)<32 || char.charCodeAt(0)===127)) throw new Error('Enter a unit name of up to 40 characters.');
  if (rows.some(row=>String(row.id)!==String(current?.id) &&
    [row.name,row.short_name,row.symbol,row.code].some(alias=>nameOf(alias)===nameOf(name)))) {
    throw new Error('This unit name or code already exists.');
  }
  return name;
}

export function currentCounterUnit(rows,snapshot) {
  const row=rows.find(row=>String(row.id)===String(snapshot.id));
  if (!row || !counterUnitActive(row) ||
    ['name','short_name','code','symbol','updated_at'].some(field=>String(row[field]??'')!==String(snapshot[field]??''))) {
    throw new Error('This unit changed. Close and reopen Unit Master, then try again.');
  }
  return row;
}

export function hasLinkedCounterUnit(unit,products) {
  const names=new Set([unit.name,unit.short_name,unit.symbol,unit.code].map(nameOf).filter(Boolean));
  return products.some(product=>[product.unit_name,product.unitcode].some(value=>names.has(nameOf(value))));
}

import { reviewCart } from './selfCheckout.js';

export const counterScope = user => {
  const parts=[user?.id,user?.tenant_id,user?.company_code];
  return parts.some(value=>value==null||String(value).trim()==='') ? null : JSON.stringify(parts.map(String));
};

export function snapshotSelfCheckout(rows,user) {
  const scope=counterScope(user);
  if(!scope || !Array.isArray(rows) || !rows.length)return null;
  const ids=new Set();
  const lines=[];
  for(const row of rows) {
    const id=String(row?.id??'');
    if(!id || ids.has(id) || !Number.isSafeInteger(row?.quantity) || row.quantity<1)return null;
    ids.add(id);
    lines.push({id:row.id,quantity:row.quantity});
  }
  return {scope,lines};
}

export const scopedCounterDraft = (saved,user) => saved?.scope && saved.scope===counterScope(user) ? saved.draft : undefined;

export function inspectSelfCheckout(request,user,products,appConfigRows,inventoryError) {
  if(!request || request.scope!==counterScope(user))return {error:'This self-checkout list is unavailable for this cashier.'};
  if(inventoryError)return {error:'Refresh inventory before loading the self-checkout list.'};
  if(request.lines.some(line=>products.find(p=>String(p.id)===String(line.id))?.is_deleted===true))
    return {error:'The self-checkout list contains an unavailable item.'};
  return reviewCart(request.lines,products,appConfigRows);
}

export async function switchSelfCheckout(choice,{hasCurrent,canChange,readIncoming,holdCurrent,replace}) {
  if(!['load','hold','replace'].includes(choice)|| (choice==='load'&&hasCurrent))return {error:'Choose Hold or Replace for the current bill.'};
  if(!canChange())return {error:'Resolve the previous checkout before changing the cart.'};
  const first=readIncoming();
  if(first.error||!first.cart?.length)return {error:first.error||'No self-checkout items to load.'};
  if(choice==='hold'&&hasCurrent) {
    if(!await holdCurrent())return {error:'Hold was not confirmed. Your current bill remains in place. Retry Hold to avoid a duplicate.'};
    if(!canChange())return {held:true,error:'Current bill was held. Resolve the previous checkout before loading these items.'};
  }
  const checked=readIncoming();
  if(checked.error||!checked.cart?.length)return {held:choice==='hold'&&hasCurrent,error:checked.error||'No self-checkout items to load.'};
  replace(checked.cart);
  return {loaded:true};
}

const numericDraft=value=>Number.isFinite(Number(value))&&Number(value)>=0 ? Number(value):0;

export function holdPricingDetails({selectedUser,billDiscount,flatDiscount,couponCode,deliveryChargePercent}) {
  return {
    customerId:selectedUser?.id??null,
    billDiscount:numericDraft(billDiscount),
    flatDiscount:numericDraft(flatDiscount),
    couponCode:typeof couponCode==='string'?couponCode.slice(0,128):'',
    deliveryChargePercent:numericDraft(deliveryChargePercent)
  };
}

export function readHeldPricingDetails(customerInfo) {
  const details=customerInfo?.counterPricingV1;
  if(!details || typeof details!=='object')return null;
  return holdPricingDetails({...details,selectedUser:{id:details.customerId}});
}

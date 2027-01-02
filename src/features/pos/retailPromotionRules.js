// Isolated proposal for the Retail POS forms. It does not post a bill,
// allocate inventory, or override the server's current pricing rules.
const MAX_QTY=999;
const positiveId=value=>/^[1-9]\d*$/.test(String(value??''));
const quantity=value=>Number.isSafeInteger(value)&&value>0&&value<=MAX_QTY;
const cents=value=>{
  const s=String(value??'').trim();
  if (!/^\d{1,7}(?:\.\d{1,2})?$/.test(s)) return null;
  const [whole,fraction='']=s.split('.');
  return Number(whole)*100+Number(fraction.padEnd(2,'0'));
};
const own=(row,scope)=>scope?.tenantId!=null&&Boolean(scope?.companyCode)&&
  String(row?.tenant_id)===String(scope.tenantId)&&row?.company_code===scope.companyCode;
const active=row=>!row?.is_deleted&&!['inactive','0','false'].includes(String(row?.is_active).trim().toLowerCase());
const minimumTime=(value)=>{
  if(typeof value!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(value))return null;
  const [hours,minutes]=value.split(':').map(Number);
  return hours*60+minutes;
};
const clock=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});

export function isRetailOfferTime(start,end,instant) {
  const a=minimumTime(start),b=minimumTime(end);
  const time=instant instanceof Date?instant:new Date(instant);
  if(a===null||b===null||a===b||!Number.isFinite(time.valueOf()))return false;
  const parts=clock.formatToParts(time);
  const t=60*Number(parts.find(x=>x.type==='hour')?.value)+Number(parts.find(x=>x.type==='minute')?.value);
  return a<b?t>=a&&t<b:t>=a||t<b;
}

function realProduct(catalog,id,scope) {
  if(!positiveId(id)||!Array.isArray(catalog))return null;
  const matches=catalog.filter(row=>own(row,scope)&&active(row)&&String(row.id)===String(id));
  return matches.length===1?matches[0]:null;
}

export function quoteHappyHours({rule,catalog,scope,instant}) {
  if (!own(rule,scope)||rule.is_active!==true||!isRetailOfferTime(rule.startTime,rule.endTime,instant))return {status:'inactive'};
  const found=realProduct(catalog,rule.productId,scope);
  const regular=found&&cents(found.sale_rate??found.onlinerate);
  const offer=cents(rule.offerRate);
  if(!found||regular===null||offer===null||offer>=regular)return {status:'invalid'};
  return {status:'eligible',productId:String(found.id),regularPaise:regular,offerPaise:offer,savingPaise:regular-offer};
}

const pickCart=(cart,id)=>{
  if(!Array.isArray(cart))return null;
  const matches=cart.filter(row=>String(row.productId)===String(id));
  if(matches.length!==1||!quantity(matches[0].qty))return null;
  return matches[0];
};

export function quoteBuyXGetY({rule,catalog,scope,cart}) {
  if(!own(rule,scope)||rule.is_active!==true)return {status:'inactive'};
  const buy=realProduct(catalog,rule.buyId,scope),gift=realProduct(catalog,rule.giftId,scope);
  if(!buy||!gift||!quantity(rule.buyQty)||!quantity(rule.giftQty))return {status:'invalid'};
  const bought=pickCart(cart,buy.id),giftLine=pickCart(cart,gift.id);
  if(!bought)return {status:'needs_buy_item'};
  const same=String(buy.id)===String(gift.id);
  if(!same&&(!Number.isFinite(Number(buy.stock))||bought.qty>Number(buy.stock)))return {status:'not_in_stock'};
  const possible=same?Math.floor(bought.qty/(rule.buyQty+rule.giftQty)):
    Math.min(Math.floor(bought.qty/rule.buyQty),Math.floor((giftLine?.qty||0)/rule.giftQty));
  if(!possible)return {status:!same&&!giftLine?'needs_gift_item':'not_qualified'};
  if(!giftLine||!Number.isFinite(Number(gift.stock))||giftLine.qty>Number(gift.stock))return {status:'not_in_stock'};
  const freeQty=possible*rule.giftQty;
  const rate=cents(gift.sale_rate??gift.onlinerate);
  if(rate===null)return {status:'invalid'};
  return {status:'eligible',buyId:String(buy.id),giftId:String(gift.id),freeQty,discountPaise:freeQty*rate};
}

export function quoteSchemeAmount({rule,scope,regularSubtotal}) {
  if(!own(rule,scope)||rule.is_active!==true)return {status:'inactive'};
  // The screenshot does not say whether Amount is a minimum sale threshold
  // or the price for the selected bundle. Require an explicit rule, never infer it.
  if(!['minimum_purchase','bundle_price'].includes(rule.amountRule))return {status:'amount_rule_unconfirmed'};
  const amount=cents(rule.amount),subtotal=cents(regularSubtotal);
  if(amount===null||amount<=0||subtotal===null)return {status:'invalid'};
  if(rule.amountRule==='minimum_purchase'){
    return subtotal>=amount?{status:'eligible',minimumPaise:amount}:{status:'not_qualified'};
  }
  // This only quotes a confirmed basket price. A bill writer still needs to
  // validate items and quantities, allocate discounts and save tax snapshots.
  if(!rule.bundleItemsConfirmed)return {status:'bundle_items_unconfirmed'};
  return subtotal>amount?{status:'eligible',bundlePricePaise:amount,savingPaise:subtotal-amount}:{status:'not_qualified'};
}

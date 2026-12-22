import {reserveRequest} from './retryJournal.js';
const keyPattern=/^tx2_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
function journalName(user,operation){
 const scope=[user?.tenant_id,user?.company_code,user?.id];
 if(scope.some(x=>x==null||x===''))throw new Error('Verify the store and cashier first.');
 return 'nm.pending.'+JSON.stringify([...scope,operation]);
}
export function getPendingCheckout(user,storage=localStorage,legacyStorage=sessionStorage){
 if(!user?.id)return null;
 if(legacyStorage.getItem(journalName(user,'sale'))!==null)return {legacy:true};
 const value=JSON.parse(storage.getItem(journalName(user,'sale-v2'))??'null');
 if(value&&(!keyPattern.test(value.key||'')||typeof value.fingerprint!=='string'))throw new Error('The saved checkout reference needs review.');
 return value;
}
export async function reserveCheckoutAttempt(user,payload,storage=localStorage,legacyStorage=sessionStorage){
 const pending=getPendingCheckout(user,storage,legacyStorage);
 if(pending?.legacy)throw new Error('Previous checkout needs review in Orders before a new submission.');
 const fresh=pending?null:globalThis.crypto?.randomUUID?.();
 const id=pending?.key??(fresh?'tx2_'+fresh:null);
 if(!id)throw new Error('Secure checkout reference unavailable.');
 const {transaction_id:discarded,...bill}=payload; void discarded;
 return reserveRequest(user,'sale-v2',bill,id,storage);
}
export function clearConfirmedCheckout(user,key,storage=localStorage){
 const name=journalName(user,'sale-v2');
 const value=JSON.parse(storage.getItem(name)??'null');
 if(value?.key===key)storage.removeItem(name);
}
export async function reconcileCheckout(rpc,user,key,abandon=false){
 if(!keyPattern.test(key||''))return {status:'unavailable'};
 try{
  const {data,error}=await rpc(abandon?'pos_checkout_abandon':'pos_checkout_status',{p_tenant_id:user?.tenant_id,p_company_code:user?.company_code,p_request_id:key});
  if(error)return {status:'unavailable'};
  if(data?.status==='unknown'||data?.status==='abandoned')return {status:data.status};
  const id=String(data?.order_id??'');
  if(data?.status==='saved'&&/^[1-9]\d*$/.test(id)&&Number.isSafeInteger(Number(id)))return {status:'saved',orderId:Number(id)};
 }catch{/* Unavailable never implies unsaved. */}
 return {status:'unavailable'};
}

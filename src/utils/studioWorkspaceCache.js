// Session-memory cache. Never persist company settings in browser storage.
const entries=new Map();
const ttl=30000;
const key=(tenant,company)=>JSON.stringify([tenant,company]);
export function clearStudioWorkspaceCache(){entries.clear();}
export function forgetStudioWorkspace(tenant,company){entries.delete(key(tenant,company));}
export function rememberStudioWorkspace(tenant,company,data){
  entries.set(key(tenant,company),{data,expires:Date.now()+ttl});
}
export async function loadStudioWorkspace(client,tenant,company){
  if(!tenant||!company)throw new Error('Company scope required');
  const k=key(tenant,company), cached=entries.get(k);
  if(cached?.data&&cached.expires>Date.now())return {data:cached.data,error:null};
  if(cached?.promise)return cached.promise;
  const entry={};
  const promise=Promise.resolve(client.rpc('studio_workspace',{p_tenant:tenant,p_company:company}))
    .then(result=>{
      if(entries.get(k)===entry){
        if(!result.error&&result.data?.live)rememberStudioWorkspace(tenant,company,result.data);
        else entries.delete(k);
      }
      return result;
    },error=>{if(entries.get(k)===entry)entries.delete(k);throw error;});
  entry.promise=promise;entries.set(k,entry);
  return promise;
}

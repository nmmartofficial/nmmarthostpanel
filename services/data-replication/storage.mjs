import pg from 'pg';
import {hash} from './core.mjs';
const e=process.env, apply=e.SYNC_APPLY==='true';
const allowed=new Set((e.SYNC_STORAGE_BUCKETS||'').split(',').map(x=>x.trim()).filter(Boolean));
const max=Number(e.SYNC_MAX_FILE_BYTES||52428800);
const log=(event,data={})=>console.log(JSON.stringify({at:new Date().toISOString(),event,...data}));
function db(value){
  if(!value)throw Error('Missing database URL');
  const u=new URL(value), local=['localhost','127.0.0.1','[::1]'].includes(u.hostname);
  if(!['postgres:','postgresql:'].includes(u.protocol))throw Error('Invalid database URL');
  for(const k of ['sslmode','sslcert','sslkey','sslrootcert'])u.searchParams.delete(k);
  return new pg.Client({connectionString:u.toString(),ssl:local?false:{rejectUnauthorized:true},connectionTimeoutMillis:10000});
}
function endpoint(value){
  const u=new URL(value);if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash)throw Error('HTTPS origin required');
  return u.origin;
}
function objectPath(bucket,name){
  const parts=[bucket,...name.split('/')];
  if(parts.some(p=>!p||p==='.'||p==='..'))throw Error('Invalid object path');
  return parts.map(encodeURIComponent).join('/');
}
async function bytes(response){
  if(!response.ok)throw Error('Storage read failed');
  if(Number(response.headers.get('content-length')||0)>max)throw Error('Object too large');
  const reader=response.body.getReader(), chunks=[];let size=0;
  for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;
    if(size>max){await reader.cancel();throw Error('Object too large');}chunks.push(Buffer.from(value));}
  return Buffer.concat(chunks);
}
const s=db(e.SOURCE_DATABASE_URL), t=db(e.TARGET_DATABASE_URL);
try{
  const source=endpoint(e.SOURCE_STORAGE_URL), target=endpoint(e.TARGET_STORAGE_URL);
  if(source===target||!e.SOURCE_STORAGE_KEY||!e.TARGET_STORAGE_KEY||!Number.isSafeInteger(max)||max<1)throw Error('Invalid configuration');
  await s.connect();await t.connect();
  const sb=(await s.query('SELECT id,public FROM storage.buckets ORDER BY id')).rows;
  const tb=(await t.query('SELECT id,public FROM storage.buckets ORDER BY id')).rows;
  let issues=0,matched=0,copied=0,missing=0;
  for(const bucket of sb){
    const other=tb.find(b=>b.id===bucket.id);
    if(!other||other.public!==bucket.public){log('bucket_review_required',{bucketHash:hash(bucket.id)});issues++;continue;}
    if(apply&&!allowed.has(bucket.id)){log('bucket_not_approved',{bucketHash:hash(bucket.id)});issues++;continue;}
    const objects=(await s.query('SELECT name FROM storage.objects WHERE bucket_id=$1 ORDER BY name',[bucket.id])).rows;
    for(const {name} of objects){
      const keyHash=hash(bucket.id+'/'+name);
      try{
        const p=objectPath(bucket.id,name);
        const headers=k=>({apikey:k,Authorization:'Bearer '+k});
        const get=(base,key)=>fetch(base+'/storage/v1/object/authenticated/'+p,{headers:headers(key),redirect:'error',signal:AbortSignal.timeout(60000)});
        const original=await get(source,e.SOURCE_STORAGE_KEY), type=original.headers.get('content-type')||'application/octet-stream';
        const data=await bytes(original), digest=hash(data);
        const exists=(await t.query('SELECT 1 FROM storage.objects WHERE bucket_id=$1 AND name=$2',[bucket.id,name])).rowCount>0;
        if(exists){const current=await bytes(await get(target,e.TARGET_STORAGE_KEY));
          if(hash(current)!==digest){issues++;log('object_conflict',{keyHash});}else matched++;continue;}
        missing++;
        if(!apply)continue;
        const response=await fetch(target+'/storage/v1/object/'+p,{method:'POST',redirect:'error',
          headers:{...headers(e.TARGET_STORAGE_KEY),'Content-Type':type,'x-upsert':'false'},body:data,signal:AbortSignal.timeout(60000)});
        if(!response.ok)throw Error('Upload failed');
        if(hash(await bytes(await get(target,e.TARGET_STORAGE_KEY)))!==digest)throw Error('Verification failed');
        copied++;
      }catch{issues++;log('object_error',{keyHash});}
    }
  }
  log('storage_complete',{mode:apply?'apply':'read-only',matched,missing,copied,issues});
  if(issues||(!apply&&missing))process.exitCode=2;
}catch{log('storage_failed',{reason:'configuration_or_connection'});process.exitCode=1;}
finally{await Promise.allSettled([s.end(),t.end()]);}

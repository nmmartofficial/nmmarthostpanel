import http from "node:http";
import https from "node:https";
import {randomUUID} from "node:crypto";
import {readFile,writeFile,rename,appendFile,mkdir} from "node:fs/promises";
import path from "node:path";
import {verifyAdminToken,canPromote,validTarget} from "./control.mjs";
import {validateCatalogWrite,confirmedCatalogWrite} from "./catalog-write.mjs";

const env=process.env;
const dir=path.resolve(env.CONTROL_STATE_DIR||"./state");
const issuer=env.CONTROL_JWT_ISSUER;
const admins=(env.CONTROL_ADMIN_IDS||"").split(",").map(s=>s.trim()).filter(Boolean);
const jwks=env.CONTROL_JWKS_FILE?JSON.parse(await readFile(env.CONTROL_JWKS_FILE,"utf8")):null;
const adminAuth={secret:env.CONTROL_JWT_SECRET,jwks,issuer,admins};
const origin=env.CONTROL_ADMIN_ORIGIN;
function endpoint(value) {
  if(!value)return null;
  const u=new URL(value);
  if(u.username||u.password||u.search||u.hash||
    (u.protocol!=="https:" && !(u.protocol==="http:"&&["localhost","127.0.0.1"].includes(u.hostname))))
    throw new Error("Upstreams require HTTPS or loopback HTTP");
  return u;
}
const upstreams={primary:endpoint(env.PRIMARY_URL),standby:endpoint(env.STANDBY_URL)};
const coordinator=endpoint(env.SWITCH_COORDINATOR_URL);
const keys={primary:env.PRIMARY_PUBLIC_KEY,standby:env.STANDBY_PUBLIC_KEY};
const configuration={primary:!!(upstreams.primary&&keys.primary),standby:!!(upstreams.standby&&keys.standby),
  coordinator:!!(coordinator&&env.COORDINATOR_TOKEN),adminAuth:!!(issuer&&admins.length&&(adminAuth.secret||jwks)&&origin)};
const enabled=env.GATEWAY_ENABLED==="true"&&Object.values(configuration).every(Boolean);
await mkdir(dir,{recursive:true,mode:0o700});
const stateFile=path.join(dir,"routing.json");
let state;
try { state=JSON.parse(await readFile(stateFile,"utf8")); }
catch(e) { if(e.code!=="ENOENT")throw e; state={active:"primary",pending:null}; }
if(!validTarget(state.active))throw new Error("Invalid routing state");
let switching=false,inFlight=0;
const sockets=new Set();
async function persist(next) {
  const tmp=stateFile+".tmp";
  await writeFile(tmp,JSON.stringify(next),{mode:0o600});
  await rename(tmp,stateFile);
  state=next;
}
async function audit(event) {
  await appendFile(path.join(dir,"audit.jsonl"),JSON.stringify({at:new Date().toISOString(),...event})+"\n",{mode:0o600});
}
async function syncStatus(){
  if(!env.SYNC_STATUS_FILE)return null;
  try{
    const s=JSON.parse(await readFile(env.SYNC_STATUS_FILE,'utf8'));
    if(!['running','ok','attention'].includes(s.state)||!['apply','read-only'].includes(s.mode))return null;
    return {state:s.state,mode:s.mode,startedAt:s.startedAt,finishedAt:s.finishedAt,
      databaseExit:s.databaseExit,storageExit:s.storageExit};
  }catch{return null;}
}
function reply(res,status,data) {
  res.writeHead(status,{"Content-Type":"application/json","Cache-Control":"no-store",
    ...(origin?{"Access-Control-Allow-Origin":origin,"Vary":"Origin"}:{})});
  res.end(JSON.stringify(data));
}
async function health(target) {
  if(!upstreams[target]||!keys[target])return "unconfigured";
  try {
    const r=await fetch(new URL("/auth/v1/health",upstreams[target]),{
      headers:keys[target]?{apikey:keys[target]}:{},signal:AbortSignal.timeout(4000),redirect:"error"});
    return r.ok?"reachable":r.status===401||r.status===403?"unauthorized":"unreachable";
  } catch {return "unreachable";}
}
async function body(req) {
  let s="";
  for await(const c of req){s+=c;if(s.length>16384)throw new Error("Body too large");}
  return JSON.parse(s);
}
function actor(req) {
  const token=/^Bearer (\S+)$/.exec(req.headers.authorization||"")?.[1];
  return token?verifyAdminToken(token,adminAuth):null;
}
const allowedPath=p=>/^\/(rest|auth|storage|functions|realtime)\/v1\//.test(p);
async function control(req,res,url) {
  if(req.headers.origin&&req.headers.origin!==origin)return reply(res,403,{error:"Origin rejected"});
  if(req.method==="OPTIONS"){
    res.writeHead(204,{"Access-Control-Allow-Origin":origin||"null","Access-Control-Allow-Methods":"GET,POST,OPTIONS",
      "Access-Control-Allow-Headers":"Authorization,Content-Type","Vary":"Origin"});return res.end();
  }
  const user=actor(req);
  if(!user)return reply(res,401,{error:"Administrator session required"});
  if(url.pathname==="/control/connect"&&req.method==="POST"){
    const [primary,standby]=await Promise.all([health("primary"),health("standby")]);
    const connected=primary==="reachable"&&standby==="reachable";
    await audit({event:"server_connection_checked",user,primary,standby});
    return reply(res,200,{connected,servers:{primary,standby},configuration,
      endpoints:{primary:upstreams.primary?.origin||null,standby:upstreams.standby?.origin||null},
      checkedAt:new Date().toISOString(),sync:await syncStatus(),configured:enabled,active:state.active,
      pending:!!state.pending||switching,pendingTarget:state.pending?.to||null});
  }
  if(url.pathname==="/control/status"&&req.method==="GET"){
    const [primary,standby]=await Promise.all([health("primary"),health("standby")]);
    return reply(res,200,{configured:enabled,active:state.active,pending:!!state.pending||switching,pendingTarget:state.pending?.to||null,
      configuration,sync:await syncStatus(),checkedAt:new Date().toISOString(),
      endpoints:{primary:upstreams.primary?.origin||null,standby:upstreams.standby?.origin||null},
      servers:{primary,standby}});
  }
  if (["/control/catalog/read","/control/catalog/write"].includes(url.pathname) && req.method==="POST") {
    if(!configuration.coordinator || state.pending || switching) return reply(res,409,{error:"Catalog coordinator unavailable or switch pending"});
    let input; try { input=await body(req); } catch { return reply(res,400,{error:"Invalid request"}); }
    const reading=url.pathname.endsWith('/read');
    const valid=reading ? validateCatalogWrite({...input,destination:'primary',operationId:'00000000-0000-4000-8000-000000000000',revision:'read',patch:{name:'read'}}) : validateCatalogWrite(input);
    if(!valid) return reply(res,400,{error:"Invalid catalog request"});
    try {
      const payload=reading?{table:valid.table,recordId:valid.recordId}:valid;
      const response=await fetch(new URL(reading?'/catalog/read':'/catalog/write',coordinator),{
        method:'POST',redirect:'error',headers:{'Content-Type':'application/json',Authorization:'Bearer '+env.COORDINATOR_TOKEN},
        body:JSON.stringify({...payload,actor:user}),signal:AbortSignal.timeout(30000)});
      if(response.status===409) return reply(res,409,{error:'Record changed or destination is not safe. Reload before retrying.'});
      const result=response.ok?await response.json():null;
      if(reading && result && typeof result.revision==='string' && result.record && typeof result.record==='object')
        return reply(res,200,{record:result.record,revision:result.revision});
      if(!reading && confirmedCatalogWrite(result,valid)) {
        await audit({event:'catalog_write_confirmed',user,table:valid.table,recordId:valid.recordId,destination:valid.destination,operationId:valid.operationId});
        return reply(res,200,{status:'committed',operationId:valid.operationId,verifiedDestinations:result.verifiedDestinations});
      }
      return reply(res,503,{error:'Write not confirmed. Check coordinator operation status before retrying.'});
    } catch { return reply(res,503,{error:'Coordinator unavailable. Check operation status before retrying.'}); }
  }
  if(url.pathname!=="/control/switch"||req.method!=="POST")return reply(res,404,{error:"Not found"});
  if(!enabled||switching)return reply(res,409,{error:"Switch unavailable"});
  let input;try{input=await body(req);}catch{return reply(res,400,{error:"Invalid request"});}
  if(!validTarget(input.target)||typeof input.reason!=="string"||!input.reason.trim()||input.reason.length>300||
    input.confirm!==input.target)return reply(res,400,{error:"Target, confirmation and reason required"});
  const from=state.pending?.from||state.active,to=input.target;
  if(from===to||state.pending&&state.pending.to!==to)return reply(res,409,{error:"Resolve the pending switch first"});
  if(await health(to)!=="reachable")return reply(res,409,{error:"Target is unreachable"});
  if(switching||state.active!==from||(state.pending&&state.pending.to!==to))return reply(res,409,{error:"Switch already in progress"});
  switching=true;
  const operationId=state.pending?.operationId||randomUUID();
  try {
    await persist({active:from,pending:{from,to,operationId}});
    for(const socket of sockets)socket.destroy();
    const deadline=Date.now()+15000;
    while(inFlight&&Date.now()<deadline)await new Promise(r=>setTimeout(r,50));
    if(inFlight)throw new Error("Requests did not drain");
    await audit({event:"switch_requested",user,from,to,operationId,reason:input.reason.trim()});
    const response=await fetch(new URL("/switch",coordinator),{method:"POST",redirect:"error",
      headers:{"Content-Type":"application/json",Authorization:"Bearer "+env.COORDINATOR_TOKEN},
      body:JSON.stringify({from,to,operationId}),signal:AbortSignal.timeout(30000)});
    const proof=response.ok?await response.json():null;
    if(!canPromote(proof,from,to)||proof.operationId!==operationId)throw new Error("Coordinator did not confirm safe promotion");
    await audit({event:"switch_confirmed",user,from,to,operationId});
    await persist({active:to,pending:null});
    return reply(res,200,{active:to});
  } catch {
    // A partially completed promotion must never silently fall back to the old writer.
    return reply(res,503,{error:"Switch pending. Check coordinator and retry the same target."});
  } finally {switching=false;}
}
const hop=new Set(["connection","keep-alive","proxy-authenticate","proxy-authorization","te","trailer","transfer-encoding","upgrade","host"]);
function headersFor(req,target) {
  const headers=Object.fromEntries(Object.entries(req.headers).filter(([k])=>!hop.has(k.toLowerCase())));
  if(headers.apikey&&keys[target]){
    const supplied=headers.apikey;
    if(headers.authorization==='Bearer '+supplied)headers.authorization='Bearer '+keys[target];
    headers.apikey=keys[target];
  }
  return headers;
}
const server=http.createServer(async(req,res)=>{
  let url;try{url=new URL(req.url,"http://gateway");}catch{return reply(res,400,{error:"Invalid URL"});}
  // Container liveness only. Routing and configuration details require admin auth.
  if(url.pathname==="/healthz"&&req.method==="GET")return reply(res,200,{ok:true});
  if(url.pathname.startsWith("/control/")){
    try{return await control(req,res,url);}catch{return reply(res,500,{error:"Control unavailable"});}
  }
  if(!enabled||state.pending||switching||!allowedPath(url.pathname))return reply(res,503,{error:"Gateway unavailable"});
  const target=state.active,base=upstreams[target],client=base.protocol==="https:"?https:http;
  inFlight++;
  let done=false;const finish=()=>{if(!done){done=true;inFlight--;}};
  const upstream=client.request(new URL(url.pathname+url.search,base),{method:req.method,headers:headersFor(req,target)},r=>{
    res.writeHead(r.statusCode,r.headers);r.pipe(res);r.on("end",finish);r.on("error",finish);
  });
  upstream.on("error",()=>{finish();if(!res.headersSent)reply(res,502,{error:"Upstream unavailable"});else res.destroy();});
  res.on("close",()=>{upstream.destroy();finish();});req.pipe(upstream);
});
server.on("upgrade",(req,socket,head)=>{
  let url;try{url=new URL(req.url,"http://gateway");}catch{return socket.destroy();}
  if(!enabled||state.pending||switching||!url.pathname.startsWith("/realtime/v1/"))return socket.destroy();
  const target=state.active,base=upstreams[target],client=base.protocol==="https:"?https:http;
  const headers=headersFor(req,target);headers.connection="Upgrade";headers.upgrade="websocket";
  const upstreamUrl=new URL(url.pathname+url.search,base);
  if(upstreamUrl.searchParams.has('apikey'))upstreamUrl.searchParams.set('apikey',keys[target]);
  const upstream=client.request(upstreamUrl,{headers});
  upstream.on("upgrade",(res,remote,remoteHead)=>{
    socket.write("HTTP/1.1 101 Switching Protocols\r\n"+Object.entries(res.headers).map(([k,v])=>k+": "+v+"\r\n").join("")+"\r\n");
    if(head.length)remote.write(head);if(remoteHead.length)socket.write(remoteHead);
    sockets.add(socket);socket.on("close",()=>{sockets.delete(socket);remote.destroy();});
    remote.on("error",()=>socket.destroy());socket.on("error",()=>remote.destroy());socket.pipe(remote).pipe(socket);
  });
  upstream.on("response",r=>{r.resume();socket.destroy();});upstream.on("error",()=>socket.destroy());upstream.end();
});
server.listen(Number(env.PORT||8080),env.HOST||"127.0.0.1");

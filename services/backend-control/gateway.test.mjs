import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import {spawn} from "node:child_process";
import {mkdtemp,rm} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {createHmac} from "node:crypto";

const listen=server=>new Promise(r=>server.listen(0,"127.0.0.1",()=>r(server.address().port)));
const close=server=>new Promise(r=>server.close(r));
test("gateway switches only after coordinator proof",async()=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),"nm-control-test-"));
  const makeUpstream=name=>http.createServer((req,res)=>{res.setHeader("Content-Type","application/json");res.end(JSON.stringify({name}));});
  const primary=makeUpstream("primary"),standby=makeUpstream("standby");
  let prove=false;
  const coordinator=http.createServer(async(req,res)=>{
    let raw="";for await(const chunk of req)raw+=chunk;
    const data=JSON.parse(raw);res.setHeader("Content-Type","application/json");
    res.end(JSON.stringify({...data,oldWriterFenced:prove,targetWritable:prove,replicationCaughtUp:prove,
      inFlightDrained:prove,authAndStorageReady:prove}));
  });
  const ports=await Promise.all([listen(primary),listen(standby),listen(coordinator)]);
  const reserve=http.createServer(),port=await listen(reserve);await close(reserve);
  const child=spawn(process.execPath,[fileURLToPath(new URL("./server.mjs",import.meta.url))],{env:{...process.env,
    PORT:String(port),HOST:"127.0.0.1",CONTROL_STATE_DIR:dir,GATEWAY_ENABLED:"true",
    PRIMARY_URL:"http://127.0.0.1:"+ports[0],STANDBY_URL:"http://127.0.0.1:"+ports[1],
    PRIMARY_PUBLIC_KEY:"primary-public",STANDBY_PUBLIC_KEY:"standby-public",
    SWITCH_COORDINATOR_URL:"http://127.0.0.1:"+ports[2],COORDINATOR_TOKEN:"test",
    CONTROL_JWT_SECRET:"secret",CONTROL_JWT_ISSUER:"issuer",CONTROL_ADMIN_IDS:"admin",
    CONTROL_ADMIN_ORIGIN:"https://admin.example",CONTROL_JWKS_FILE:""}});
  const b=x=>Buffer.from(JSON.stringify(x)).toString("base64url");
  const msg=b({alg:"HS256"})+"."+b({iss:"issuer",aud:"authenticated",role:"authenticated",sub:"admin",exp:Date.now()/1000+60});
  const auth="Bearer "+msg+"."+createHmac("sha256","secret").update(msg).digest("base64url");
  const base="http://127.0.0.1:"+port;
  try{
    for(let i=0;i<100;i++){try{await fetch(base+"/control/status");break;}catch{await new Promise(r=>setTimeout(r,50));}}
    const request=()=>fetch(base+"/control/switch",{method:"POST",headers:{Authorization:auth,"Content-Type":"application/json"},
      body:JSON.stringify({target:"standby",confirm:"standby",reason:"staging test"})});
    assert.deepEqual(await (await fetch(base+"/healthz")).json(),{ok:true});
    assert.equal((await fetch(base+"/control/status")).status,401);
    assert.equal((await fetch(base+"/control/connect",{method:"POST"})).status,401);
    const connection=await (await fetch(base+"/control/connect",{method:"POST",headers:{Authorization:auth,"Content-Type":"application/json"},body:"{}"})).json();
    assert.equal(connection.connected,true);
    assert.deepEqual(connection.servers,{primary:"reachable",standby:"reachable"});
    const status=await (await fetch(base+"/control/status",{headers:{Authorization:auth}})).json();
    assert.equal(status.configured,true);
    assert.equal(status.servers.primary,"reachable");
    assert.equal(status.endpoints.standby,"http://127.0.0.1:"+ports[1]);
    assert.equal(status.configuration.coordinator,true);
    assert.equal(JSON.stringify(status).includes("standby-public"),false);
    assert.equal((await (await fetch(base+"/rest/v1/products")).json()).name,"primary");
    assert.equal((await request()).status,503);
    assert.equal((await fetch(base+"/rest/v1/products")).status,503);
    prove=true;
    assert.equal((await request()).status,200);
    assert.equal((await (await fetch(base+"/rest/v1/products")).json()).name,"standby");
  }finally{
    if(child.exitCode===null){const exited=new Promise(r=>child.once("exit",r));child.kill();await exited;}
    await Promise.all([close(primary),close(standby),close(coordinator)]);
    await rm(dir,{recursive:true,force:true});
  }
});

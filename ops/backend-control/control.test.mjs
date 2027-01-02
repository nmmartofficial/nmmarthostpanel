import test from "node:test";
import assert from "node:assert/strict";
import {createHmac,generateKeyPairSync,sign} from "node:crypto";
import {verifyAdminToken,canPromote} from "./control.mjs";

const b=x=>Buffer.from(JSON.stringify(x)).toString("base64url");
const claims={iss:"issuer",aud:"authenticated",role:"authenticated",sub:"admin",exp:200};
const options={secret:"test-secret",issuer:"issuer",admins:["admin"],now:100};
function token(payload=claims){
  const message=b({alg:"HS256"})+"."+b(payload);
  return message+"."+createHmac("sha256",options.secret).update(message).digest("base64url");
}
test("only valid, unexpired allowlisted administrator sessions are accepted",()=>{
  assert.equal(verifyAdminToken(token(),options),"admin");
  for(const patch of [{sub:"customer"},{exp:99},{iss:"other"},{role:"anon"},{aud:"other"}])
    assert.equal(verifyAdminToken(token({...claims,...patch}),options),null);
  assert.equal(verifyAdminToken(token(),{...options,secret:"wrong"}),null);
});
test("supports a pinned asymmetric signing key",()=>{
  const {privateKey,publicKey}=generateKeyPairSync("ec",{namedCurve:"P-256"});
  const message=b({alg:"ES256",kid:"one"})+"."+b(claims);
  const signature=sign("sha256",Buffer.from(message),{key:privateKey,dsaEncoding:"ieee-p1363"}).toString("base64url");
  const jwks={keys:[{...publicKey.export({format:"jwk"}),kid:"one",alg:"ES256"}]};
  assert.equal(verifyAdminToken(message+"."+signature,{...options,secret:null,jwks}),"admin");
});
test("promotion requires all independent safety checks",()=>{
  const proof={from:"primary",to:"standby",operationId:"123",oldWriterFenced:true,targetWritable:true,
    replicationCaughtUp:true,inFlightDrained:true,authAndStorageReady:true};
  assert.equal(canPromote(proof,"primary","standby"),true);
  for(const k of ["oldWriterFenced","targetWritable","replicationCaughtUp","inFlightDrained","authAndStorageReady"])
    assert.equal(canPromote({...proof,[k]:false},"primary","standby"),false);
  assert.equal(canPromote(proof,"standby","primary"),false);
});

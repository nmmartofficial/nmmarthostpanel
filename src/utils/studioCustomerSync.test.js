import assert from 'node:assert/strict';
import {test} from 'node:test';
import {checkCustomerStudioConfig,compareCustomerStudioConfig} from './studioCustomerSync.js';
import {storeHoursDefaults} from './studioStoreHours.js';

const config={isConfigured:true,url:'https://db.example.test/',anonKey:'sb_publishable_test'};
const expected={revision:3,store_hours:storeHoursDefaults};
const scope={tenant:1,company:'NMM001',expected,config};

test('customer readiness uses the public key only and reads the exact store scope',async()=>{
  const result=await checkCustomerStudioConfig({...scope,request:async(url,options)=>{
    assert.equal(url,'https://db.example.test/rest/v1/rpc/read_studio_config');
    assert.equal(options.method,'POST');
    assert.equal(options.credentials,'omit');
    assert.equal(options.cache,'no-store');
    assert.deepEqual(options.headers,{apikey:config.anonKey,'Content-Type':'application/json'});
    assert.deepEqual(JSON.parse(options.body),{p_tenant:1,p_company:'NMM001'});
    return {ok:true,json:async()=>expected};
  }});
  assert.deepEqual(result,{status:'match',revision:3,hoursEnabled:false});
});

test('preview never accepts same revision with different schedules or malformed payload',()=>{
  const {store_hours:hours}=expected;
  const reordered=Object.fromEntries(Object.entries(hours).reverse());
  assert.equal(compareCustomerStudioConfig({revision:3,store_hours:reordered},expected).status,'match');
  assert.equal(compareCustomerStudioConfig({revision:3,store_hours:{...hours,enabled:true}},expected).status,'mismatch');
  assert.equal(compareCustomerStudioConfig({revision:4,store_hours:hours},expected).status,'mismatch');
  assert.equal(compareCustomerStudioConfig({revision:3,store_hours:{}},expected).status,'invalid');
  assert.equal(compareCustomerStudioConfig(null,expected).status,'invalid');
});

test('mock and invalid scope do not make requests; network or API errors are not successes',async()=>{
  const request=()=>assert.fail('must not make a request');
  assert.equal((await checkCustomerStudioConfig({...scope,mock:true,request})).status,'unavailable');
  assert.equal((await checkCustomerStudioConfig({...scope,tenant:null,request})).status,'unavailable');
  assert.equal((await checkCustomerStudioConfig({...scope,request:async()=>({ok:false})})).status,'unavailable');
  assert.equal((await checkCustomerStudioConfig({...scope,request:async()=>{throw new Error('network');}})).status,'unavailable');
});

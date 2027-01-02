import test from 'node:test';
import assert from 'node:assert/strict';
import {clearStudioWorkspaceCache,forgetStudioWorkspace,loadStudioWorkspace,rememberStudioWorkspace} from './studioWorkspaceCache.js';

test('scoped Studio reads share requests and refresh after saves or reloads',async()=>{
  clearStudioWorkspaceCache();
  let calls=0;
  const client={rpc:async(_name,scope)=>({data:{live:{revision:++calls},scope},error:null})};
  const [a,b]=await Promise.all([loadStudioWorkspace(client,1,'A'),loadStudioWorkspace(client,1,'A')]);
  assert.equal(calls,1);
  assert.deepEqual(a,b);
  await loadStudioWorkspace(client,2,'A');
  assert.equal(calls,2);
  rememberStudioWorkspace(1,'A',{live:{revision:9}});
  assert.equal((await loadStudioWorkspace(client,1,'A')).data.live.revision,9);
  forgetStudioWorkspace(1,'A');
  await loadStudioWorkspace(client,1,'A');
  assert.equal(calls,3);
  clearStudioWorkspaceCache();
});

test('failed and cleared in-flight reads cannot populate the cache',async()=>{
  clearStudioWorkspaceCache();
  let finish;
  const slow={rpc:()=>new Promise(resolve=>{finish=resolve;})};
  const pending=loadStudioWorkspace(slow,1,'A');
  clearStudioWorkspaceCache();
  finish({data:{live:{revision:1}},error:null});
  await pending;
  let calls=0;
  const client={rpc:async()=>{calls++;return {data:null,error:{message:'offline'}};}};
  await loadStudioWorkspace(client,1,'A');
  await loadStudioWorkspace(client,1,'A');
  assert.equal(calls,2);
});

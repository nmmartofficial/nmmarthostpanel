
import test from 'node:test';
import assert from 'node:assert/strict';
import {listStudioChanges,selectedStudioConfig} from './studioPublishChanges.js';
test('revision, runtime status and object key order are not draft changes',()=>{
  assert.deepEqual(listStudioChanges({version:1,revision:2,banner_active:false,design:{x:1,y:2}},
    {version:1,revision:3,banner_active:true,design:{y:2,x:1}}),[]);
});
test('separates website, app banner and Android changes',()=>{
  const live={design:{websiteCards:{product:{color:'#ffffff'}},slides:[{link:'/offers'}],androidDisplay:{version:1}}};
  const draft={design:{websiteCards:{product:{color:'#aaccee'}},slides:[{link:'/shop'}],androidDisplay:{version:1,sections:{home:{color:'#ffffff'}}}}};
  assert.deepEqual(listStudioChanges(live,draft).map(x=>[x.id,x.channel,x.fields]),[
    ['banner','Android',1],['websiteCards','Website',1],['android','Android',1]
  ]);
});
test('reports removed, changed and unknown settings without exposing values',()=>{
  const result=listStudioChanges({notice:'private text',enabled:true,home:{popup:true},next:{a:'secret'}},
    {notice:'new text',enabled:false,home:{},next:{a:'value'}});
  assert.deepEqual(result.map(x=>[x.id,x.fields]),[['notice',2],['popup',1],['other',1]]);
  assert.doesNotMatch(JSON.stringify(result),/private|secret|new text/);
});

test('publishing a website change leaves unrelated Android and notice fields untouched',()=>{
  const live={revision:8,design:{slides:[{link:'/old'}],websiteCards:{product:{color:'#ffffff'}}},notice:'live'};
  const draft={revision:8,design:{slides:[{link:'/new'}],websiteCards:{}},notice:'draft'};
  const selected=selectedStudioConfig(live,draft,['websiteCards']);
  assert.deepEqual(selected,{revision:8,design:{slides:[{link:'/old'}],websiteCards:{}},notice:'live'});
  assert.equal(draft.notice,'draft');
  assert.equal(selectedStudioConfig(live,draft,['wrong']),null);
  assert.equal(selectedStudioConfig(live,draft,['websiteCards','banner','notice']),null);
});

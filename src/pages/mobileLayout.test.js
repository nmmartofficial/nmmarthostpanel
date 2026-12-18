import test from 'node:test';
import assert from 'node:assert/strict';
import { defaults, moveSection, isLayout } from './mobileLayout.js';
test('move and hide keeps 12 unique IDs',()=>{
  const sections=moveSection(defaults,1,-1);
  assert.equal(sections[0],'categories');
  assert.equal(defaults[0],'hero');
  assert.equal(sections.length,12);
  assert.ok(isLayout({sections,hidden:['promo']}));
  assert.ok(!isLayout({sections,hidden:sections}));
  assert.ok(!isLayout({sections:sections.map(()=> 'hero'),hidden:[]}));
});

import {saveLayout, sameLayout} from './mobileLayout.js';
const original={sections:defaults,hidden:[]};
const next={sections:moveSection(defaults,0,1),hidden:['promo']};
function client(rows) {
  return {writes:0, filters:[], from(){return this},select(){return this},
    eq(key,value){this.filters.push([key,value]);return this},
    async maybeSingle(){return {data:rows.shift()}},
    async rpc(){this.writes++;return {data:next}}};
}
test('confirms the active layout read back for this store',async()=>{
  const db=client([null,{value:next}]);
  assert.deepEqual(await saveLayout(db,1,'A',null,next),next);
  assert.deepEqual(db.filters.slice(-3),[['tenant_id',1],['company_code','A'],['is_active',true]]);
  assert.equal(db.writes,1);
  assert.equal(sameLayout(next,{...next,hidden:['promo','promo']}),false);
});
test('blocks stale drafts and detects missing readback',async()=>{
  const db=client([{value:next}]);
  await assert.rejects(saveLayout(db,1,'A',original,next),/conflict/);
  assert.equal(db.writes,0);
  await assert.rejects(saveLayout(client([null,null]),1,'A',null,next),/not confirmed/);
});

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

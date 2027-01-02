import test from 'node:test';
import assert from 'node:assert/strict';
import {homePalettes,applyHomePalette,homeAppearanceProblem} from './homeAppearance.js';

test('all quick themes are valid and preserve individual artwork and card settings',()=>{
  assert.ok(Object.keys(homePalettes).length>=12);
  const original={version:1,sections:{categories:{image:'https://example.com/bg.png',showLabel:false}},
    items:{categories:{'1':{color:'#123456'}}},categoryRows:['#abcdef']};
  for(const key of Object.keys(homePalettes)){
    const next=applyHomePalette(original,key);
    assert.equal(homeAppearanceProblem(next),'',key);
    assert.equal(next.sections.categories.image,original.sections.categories.image,key);
    assert.equal(next.sections.categories.showLabel,false,key);
    assert.deepEqual(next.items,original.items,key);
    assert.deepEqual(next.categoryRows,original.categoryRows,key);
  }
});

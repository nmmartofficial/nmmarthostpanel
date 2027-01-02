import test from 'node:test';
import assert from 'node:assert/strict';
import {decision,dependencyOrder,ident} from './core.mjs';
test('preserves divergent and locally modified records',()=>{
  assert.equal(decision('a',null,null),'insert');
  assert.equal(decision('a','a',null),'match');
  assert.equal(decision('b','a',null),'conflict');
  assert.equal(decision('b','a',{source_hash:'a',target_hash:'a'}),'update');
  assert.equal(decision('b','c',{source_hash:'a',target_hash:'a'}),'conflict');
  assert.equal(decision('b',null,{source_hash:'a',target_hash:'a'}),'conflict');
});
test('orders parents and blocks cycles',()=>{
  const t=['child','parent','cycle'].map(name=>({name}));
  const r=dependencyOrder(t,[{child:'child',parent:'parent'},{child:'cycle',parent:'cycle'}]);
  assert.deepEqual(r.ordered.map(x=>x.name),['parent','child']);assert.deepEqual(r.blocked,['cycle']);
  assert.equal(ident('a"b'),'"a""b"');
});

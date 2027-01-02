import test from 'node:test';
import assert from 'node:assert/strict';
import {homeAppearanceProblem,resolveHomeAppearance} from './homeAppearance.js';

test('home appearance cascades shared, section and catalog card styles',()=>{
  const a={version:1,base:{buttonShape:'pill',text:'#112233'},sections:{categories:{color:'#aabbcc'}},
    items:{categories:{'12':{image:'https://example.com/c.png',showLabel:false}}}};
  assert.equal(homeAppearanceProblem(a),'');
  assert.deepEqual(resolveHomeAppearance(a,'categories',12),{buttonShape:'pill',text:'#112233',
    color:'#aabbcc',image:'https://example.com/c.png',showLabel:false});
  assert.equal(resolveHomeAppearance(a,'brands',12).color,undefined);
});
test('invalid settings and unsafe URLs are rejected',()=>{
  for(const a of [{version:2},{version:1,base:{image:'http://example.com/x'}},
    {version:1,base:{shade:81}},{version:1,sections:{wrong:{}}},
    {version:1,items:{categories:{x:{}}}},{version:1,base:{buttonShape:'other'}}])
    assert.ok(homeAppearanceProblem(a));
});

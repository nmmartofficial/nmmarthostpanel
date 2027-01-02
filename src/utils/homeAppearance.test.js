import test from 'node:test';
import assert from 'node:assert/strict';
import {homeAppearanceProblem,resolveHomeAppearance,homePalettes,applyHomePalette} from './homeAppearance.js';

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

test('category row colors accept inheritance and reject invalid values',()=>{
  assert.equal(homeAppearanceProblem({version:1,categoryRows:['#112233',null,'#abcdef']}),'');
  assert.equal(homeAppearanceProblem({version:1,brandRows:['#112233',null]}),'');
  assert.ok(homeAppearanceProblem({version:1,brandRows:['red']}));
  assert.equal(homeAppearanceProblem({version:1,sections:{categories:{title:'Fresh',spacing:'Spacious'}}}),'');
  assert.ok(homeAppearanceProblem({version:1,sections:{categories:{spacing:'Unknown'}}}));
  assert.ok(homeAppearanceProblem({version:1,categoryRows:['red']}));
  assert.ok(homeAppearanceProblem({version:1,categoryRows:Array(14).fill(null)}));
});

test('quick themes change section colors while preserving media and individual cards',()=>{
  const original={version:1,base:{image:'https://example.com/home.png'},
    sections:{categories:{image:'https://example.com/category.png',showLabel:false,color:'#111111'}},
    items:{categories:{'12':{color:'#abcdef',showLabel:true}}}};
  for(const key of Object.keys(homePalettes)){
    const next=applyHomePalette(original,key);
    assert.equal(homeAppearanceProblem(next),'');
    assert.equal(next.base.image,original.base.image);
    assert.equal(next.sections.categories.image,original.sections.categories.image);
    assert.equal(next.sections.categories.showLabel,false);
    assert.deepEqual(next.items,original.items);
    assert.equal(next.sections.categories.color,homePalettes[key].sections.categories.color);
  }
  assert.equal(original.sections.categories.color,'#111111');
});

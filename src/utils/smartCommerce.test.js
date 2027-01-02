import test from 'node:test';
import assert from 'node:assert/strict';
import {smartDefaults,smartProblem} from './smartCommerce.js';

test('smart commerce validates scheduled themes, aliases and slots',()=>{
  const c=structuredClone(smartDefaults);
  assert.equal(smartProblem(c),'');
  c.festivals=[{name:'Diwali',start:'2027-10-01',end:'2027-10-05',primary:'#123456',accent:'#abcdef',image:''}];
  c.synonyms=[['milk','दूध']];c.substitutions=[{product:'12',alternatives:['13','14']}];
  c.delivery={enabled:true,slots:[{day:1,start:'09:00',end:'12:00',capacity:10}]};
  assert.equal(smartProblem(c),'');
  for(const bad of [
    {...c,festivals:[...c.festivals,...c.festivals]},
    {...c,synonyms:[['milk',' Milk ']]},
    {...c,substitutions:[{product:'12',alternatives:['12']}]},
    {...c,delivery:{enabled:true,slots:[...c.delivery.slots,{day:1,start:'11:00',end:'13:00',capacity:1}]}},
    {...c,recommendations:{enabled:true,limit:0}},
    {...c,festivals:[{...c.festivals[0],image:'javascript:alert(1)'}]},
  ]) assert.ok(smartProblem(bad));
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {updateHomeCardColour} from './homeCardColours.js';
import {homeAppearanceProblem,resolveHomeAppearance} from './homeAppearance.js';

test('individual colours stay independent across cards and areas',()=>{
  let a={version:1,base:{color:'#ffffff'}};
  for(let i=1;i<=8;i++)a=updateHomeCardColour(a,'categories',i,'color','#'+String(i).repeat(6));
  a=updateHomeCardColour(a,'brands',1,'color','#123456');
  assert.equal(resolveHomeAppearance(a,'categories',2).color,'#222222');
  assert.equal(resolveHomeAppearance(a,'brands',1).color,'#123456');
  a=updateHomeCardColour(a,'categories',2,'color',undefined);
  assert.equal(resolveHomeAppearance(a,'categories',2).color,'#ffffff');
  assert.equal(homeAppearanceProblem(a),'');
});
test('rejects unsafe values and respects the existing card limit',()=>{
  let a={version:1};
  assert.equal(updateHomeCardColour(a,'categories',1,'color','red'),a);
  for(let i=1;i<=40;i++)a=updateHomeCardColour(a,'categories',i,'color','#123456');
  assert.equal(updateHomeCardColour(a,'categories',41,'color','#abcdef'),a);
});

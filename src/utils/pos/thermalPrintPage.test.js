import test from 'node:test';
import assert from 'node:assert/strict';
import {printMeasuredThermalPage,thermalHeightMm} from './thermalPrintPage.js';

test('roll length uses actual content height plus only rounding clearance',()=>{
  assert.equal(thermalHeightMm(96),27);
  assert.equal(thermalHeightMm(384),103);
  assert.throws(()=>thermalHeightMm(0),/could not be measured/);
});

test('print prepares an explicit 80mm width and fits the rendered receipt',async()=>{
  const handlers={}; const style={}; let printed=0,closed=0, focused=0;
  const receipt={scrollHeight:188,getBoundingClientRect:()=>({height:187.5}),querySelectorAll:()=>[]};
  const doc={
    documentElement:{style:{}},body:{style:{}},head:{append:el=>assert.equal(el,style)},
    querySelector:()=>receipt,createElement:()=>style,fonts:{ready:Promise.resolve()}
  };
  const w={document:doc,addEventListener:(event,fn)=>handlers[event]=fn,focus:()=>focused++,print:()=>printed++,close:()=>closed++};
  await printMeasuredThermalPage(w,'.receipt');
  assert.equal(doc.body.style.width,'80mm');
  assert.match(style.textContent,/size: 80mm 51mm/);
  assert.equal(printed,1);assert.equal(focused,1);
  receipt.scrollHeight=200;handlers.beforeprint();
  assert.match(style.textContent,/size: 80mm 54mm/);
  handlers.afterprint();assert.equal(closed,1);
});

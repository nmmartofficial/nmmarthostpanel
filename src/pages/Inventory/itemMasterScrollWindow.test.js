import test from 'node:test';
import assert from 'node:assert/strict';
import { ITEM_MASTER_ROW_HEIGHT as px,itemMasterScrollWindow } from './itemMasterScrollWindow.js';

test('first and last catalog rows are reachable without rendering thousands of rows',()=>{
  const count=8246, height=500;
  const first=itemMasterScrollWindow(count,0,height);
  const last=itemMasterScrollWindow(count,count*px-height,height);
  assert.equal(first.start,0);
  assert.equal(last.end,count);
  assert.equal(last.after,0);
  assert(last.end-last.start<=50);
  for (const result of [first,last,itemMasterScrollWindow(count,1200,height)]) {
    assert.equal(result.before+result.after+(result.end-result.start)*px,count*px);
  }
});
test('empty, short and newly filtered catalogs never render an invalid range',()=>{
  assert.deepEqual(itemMasterScrollWindow(0,80,600),{start:0,end:0,before:0,after:0});
  assert.deepEqual(itemMasterScrollWindow(7,80000,400),{start:0,end:7,before:0,after:0});
});

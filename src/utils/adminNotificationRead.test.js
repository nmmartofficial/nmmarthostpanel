import test from 'node:test';
import assert from 'node:assert/strict';
import {markNotificationsRead} from './adminNotificationRead.js';
test('Mark all serializes updates, verifies each result and keeps failures visible',async()=>{
 let active=false;
 const result=await markNotificationsRead([1,2,3,'1'],async id=>{
  assert.equal(active,false);active=true;await Promise.resolve();active=false;
  if(id===3)throw new Error('offline');
  return {success:true,data:{id,is_read:id===1}};
 });
 assert.deepEqual(result,{confirmed:[1],failed:[2,3]});
});

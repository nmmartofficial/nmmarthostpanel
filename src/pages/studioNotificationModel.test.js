import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildNotification} from './studioNotificationModel.js';

const form = {title:' Sale ',body:' Go ',image:'',route:'/offers',audience:'all',when:'later',time:'2027-01-10T19:20'};
const now = Date.parse('2027-01-10T13:00:00Z');
test('IST schedule converts to UTC and queue retries keep an explicit identifier',()=>{
  const payload=buildNotification(form,['unused'],'same',now);
  assert.equal(payload.p_scheduled_at,'2027-01-10T13:50:00.000Z');
  assert.equal(payload.p_id,'same');
  assert.deepEqual(payload.p_recipients,[]);
  assert.equal(payload.p_title,'Sale');
});
test('empty customer selection never silently broadens audience',()=>{
  assert.throws(()=>buildNotification({...form,audience:'selected'},[],'id',now),/Select/);
  assert.deepEqual(buildNotification({...form,audience:'selected'},['one','one'],'id',now).p_recipients,['one']);
});
test('reject arbitrary redirects, non-HTTPS images and expired times',()=>{
  assert.throws(()=>buildNotification({...form,route:'//example.com'},[],'id',now),/destination/);
  assert.throws(()=>buildNotification({...form,image:'http://example.com/x.png'},[],'id',now),/HTTPS/);
  assert.throws(()=>buildNotification({...form,time:'2027-01-10T18:00'},[],'id',now),/future/);
});

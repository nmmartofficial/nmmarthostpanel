import test from 'node:test';
import assert from 'node:assert/strict';
import {getStudioPublishIssues,studioImageUrl} from './studioPublishCheck.js';

test('does not warn about photo or fields on inactive sections',()=>{
  assert.deepEqual(getStudioPublishIssues({design:{bannerOn:false,slides:[{image:''}],splash:false},engagement:{pages:[{enabled:false,blocks:[{type:'Image',target:''}]}]}}),[]);
});
test('allows an always-on campaign and warns about missing banner photo',()=>{
  const issues=getStudioPublishIssues({design:{bannerOn:true,bannerStart:'',bannerEnd:'',slides:[{image:'',link:'/offers'}]}});
  assert.deepEqual(issues.map(({severity,section})=>[severity,section]),[['warning','Banner manager']]);
});
test('blocks impossible or reversed India time windows',()=>{
  const issues=getStudioPublishIssues({design:{festOn:true,festStart:'2027-02-30T08:00',festEnd:'2027-03-01T08:00'},engagement:{flash:{enabled:true,start:'2027-04-11T12:00',end:'2027-04-11T08:00',offerId:'23'}}});
  assert.deepEqual(issues.map(({severity,section})=>[severity,section]),[['error','Festival theme'],['error','Flash Sale']]);
});
test('rejects unsafe link types while distinguishing missing photos',()=>{
  const issues=getStudioPublishIssues({engagement:{floating:{enabled:true,action:'WhatsApp',target:'12345'},pages:[{enabled:true,title:'Offers',blocks:[{type:'Button',target:'javascript:alert(1)'},{type:'Image',target:''}]}]}});
  assert.deepEqual(issues.map(x=>x.severity),['error','error','warning']);
  assert.equal(studioImageUrl('https://u:p@example.com/image'),null);
  assert.equal(studioImageUrl('https://example.com/images/offer.png'),'https://example.com/images/offer.png');
});

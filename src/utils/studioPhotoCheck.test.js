import test from 'node:test';
import assert from 'node:assert/strict';
import {collectStudioPhotos,checkStudioPhotos} from './studioPhotoCheck.js';
import {getStudioPublishIssues} from './studioPublishCheck.js';

test('collects configured artwork once and reports unsafe addresses',()=>{
  const config={design:{splash:true,logo:'https://example.com/logo.png',androidDisplay:{
    header:{logo:'https://example.com/logo.png',background:'javascript:bad'}
  },homeAppearance:{sections:{brands:{image:'https://example.com/brand.png'}}}}};
  const photos=collectStudioPhotos(config);
  assert.equal(photos.length,3);
  assert.equal(photos.filter(p=>p.valid).length,2);
  assert.ok(getStudioPublishIssues(config).some(x=>x.severity==='error'&&x.section==='Artwork'));
});

test('warns about matching section overrides without blocking publication',()=>{
  const config={design:{homeAppearance:{sections:{brands:{color:'#123456'}}},
    androidDisplay:{sections:{brands:{color:'#abcdef'}}}}};
  const issues=getStudioPublishIssues(config);
  assert.equal(issues.length,1);
  assert.equal(issues[0].severity,'warning');
  assert.equal(issues[0].tool,'Home appearance');
});

test('checks at most 80 valid addresses and handles failed loads',async()=>{
  const photos=Array.from({length:90},(_,i)=>({url:'https://example.com/'+i,valid:true,label:String(i)}));
  const results=await checkStudioPhotos(photos,async url=>{if(url.endsWith('/1'))throw Error();return true;});
  assert.equal(results.length,80);
  assert.equal(results.filter(r=>!r.ok).length,1);
});

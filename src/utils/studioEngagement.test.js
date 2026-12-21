import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {contactHref, engagementProblem, flashClock, indiaInstant} from './studioEngagement.js';

const defaults=JSON.parse(readFileSync(new URL('../pages/studioEngagement.json',import.meta.url),'utf8'));
const flash={enabled:true,title:'Weekend offers',offerId:'7',start:'2030-01-01T09:00',end:'2030-01-01T10:00'};
const page={slug:'weekend-offer',title:'Weekend offer',enabled:true,blocks:[{type:'Button',title:'Shop',body:'',target:'/products'}]};
const configured={...defaults,flash,pages:[page,{...page,slug:'draft-page',enabled:false}]};

test('engagement options validate schedules, phone links and pages',()=>{
  assert.equal(engagementProblem(defaults),'');
  assert.equal(engagementProblem(configured),'');
  assert.equal(indiaInstant('2030-01-01T09:00'),Date.parse('2030-01-01T03:30:00Z'));
  assert.ok(Number.isNaN(indiaInstant('2030-02-30T09:00')));
  assert.deepEqual(flashClock(flash,indiaInstant(flash.start)-1000),{scheduled:true,seconds:1});
  assert.deepEqual(flashClock(flash,indiaInstant(flash.start)),{scheduled:false,seconds:3600});
  assert.equal(flashClock(flash,indiaInstant(flash.end)),null);
  assert.equal(contactHref({...defaults.floating,enabled:true,target:'+918282827240'}),'https://wa.me/918282827240');
  assert.ok(engagementProblem({...defaults,pages:[page,page]}));
  assert.ok(engagementProblem({...defaults,pages:[{...page,blocks:[{...page.blocks[0],target:'//example.org'}]}]}));
});

test('engagement RPC validates writes, keeps drafts private and supports rollback',async()=>{
  const db=new PGlite();
  try{
    for(const name of ['store-fixture','studio-config','studio-shapes','studio-home','studio-releases','studio-design','studio-shopping','studio-engagement']){
      await db.exec(readFileSync('qa/'+name+'.sql','utf8'));
    }
    const read=async()=> (await db.query("select read_studio_config(1,'A') as result")).rows[0].result;
    const run=async(action,rev,seq,conf)=> (await db.query("select studio_workspace(1,'A',$1,$2,$3,$4) as result",[action,rev,seq,conf])).rows[0].result;
    await db.exec("set role authenticated; set fixture.user_id='00000000-0000-0000-0000-000000000003'");
    const base=await read();
    assert.deepEqual(base.engagement,defaults);
    for(const bad of [{...configured,flash:{...flash,start:'2030-02-30T09:00'}},{...configured,pages:[page,page]}]){
      await assert.rejects(run('publish',0,0,{...base,engagement:bad}),/check constraint/);
    }
    await run('draft',0,0,{...base,engagement:configured});
    assert.equal((await read()).engagement.pages.length,0);
    await run('publish',0,1,{...base,engagement:configured});
    assert.equal((await read()).engagement.pages.length,2);
    await db.exec("reset role; set fixture.user_id='00000000-0000-0000-0000-000000000001'; set role anon");
    assert.equal((await read()).engagement.pages.length,1);
    assert.equal((await read()).engagement.pages[0].slug,'weekend-offer');
    await assert.rejects(run('read',null,null,null),/permission denied/);
    await db.exec("reset role; set role authenticated; set fixture.user_id='00000000-0000-0000-0000-000000000003'");
    const workspace=await run('read',null,null,null);
    await run('publish',1,2,workspace.history[0].config);
    assert.deepEqual((await read()).engagement,defaults);
  }finally{await db.close();}
});

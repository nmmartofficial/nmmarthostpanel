import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {getStoreHoursStatus,storeHoursDefaults,storeHoursProblem} from './studioStoreHours.js';

function enabledHours(){
  const value=structuredClone(storeHoursDefaults);
  value.enabled=true;
  value.weekly.mon.closed=false;
  value.notice='Delivery updates here.';
  return value;
}

test('inactive defaults do not report the store closed or pause orders',()=>{
  assert.equal(storeHoursProblem(storeHoursDefaults),'');
  assert.equal(getStoreHoursStatus(storeHoursDefaults).storeOpen,null);
  assert.equal(getStoreHoursStatus(storeHoursDefaults).deliveryPaused,false);
});

test('India-local day, opening, closing and holiday precedence are deterministic',()=>{
  const value=enabledHours();
  assert.equal(getStoreHoursStatus(value,'2026-12-20T21:00:00Z').date,'2026-12-21');
  assert.equal(getStoreHoursStatus(value,'2026-12-21T03:29:59Z').storeOpen,false);
  assert.equal(getStoreHoursStatus(value,'2026-12-21T03:30:00Z').storeOpen,true);
  assert.equal(getStoreHoursStatus(value,'2026-12-21T15:30:00Z').storeOpen,false);
  value.holidays=[{date:'2026-12-21',note:'Closed for holiday'}];
  assert.equal(getStoreHoursStatus(value,'2026-12-21T04:00:00Z').storeOpen,false);
  assert.equal(getStoreHoursStatus(value,'2026-12-21T04:00:00Z').notice,'Closed for holiday');
});

test('temporary pause has an inclusive start and exclusive finish and does not change opening hours',()=>{
  const value=enabledHours();
  value.deliveryPause={enabled:true,start:'2026-12-21T10:00',end:'2026-12-21T10:30'};
  assert.equal(getStoreHoursStatus(value,'2026-12-21T04:29:59Z').deliveryPaused,false);
  assert.equal(getStoreHoursStatus(value,'2026-12-21T04:30:00Z').deliveryPaused,true);
  assert.equal(getStoreHoursStatus(value,'2026-12-21T04:30:00Z').storeOpen,true);
  assert.equal(getStoreHoursStatus(value,'2026-12-21T05:00:00Z').deliveryPaused,false);
});

function invalidConfigs(){
  const original=enabledHours();
  return [
    {...original,enabled:'true'},
    {...original,holidays:[{date:'2026-02-29',note:''}]},
    {...original,holidays:[{date:'2028-02-29',note:''},{date:'2028-02-29',note:'dupe'}]},
    {...original,weekly:{...original.weekly,mon:{closed:false,opens:'20:00',closes:'08:00'}}},
    {...original,deliveryPause:{enabled:true,start:'2026-04-31T10:00',end:'2026-05-01T10:00'}},
    {...original,deliveryPause:{enabled:true,start:'2026-05-01T10:00',end:'2026-05-01T10:00'}},
    {...original,notice:'🌴'.repeat(241)},
  ];
}

test('client rejects invalid calendar dates, duplicates, overnight hours and malformed pauses',()=>{
  for(const bad of invalidConfigs()) assert.ok(storeHoursProblem(bad));
  assert.equal(storeHoursProblem({...enabledHours(),holidays:[{date:'2028-02-29',note:''}]}),'');
});

test('Store Hours SQL preserves tenant-scoped RPC access, old clients, drafts, live config and revision history',async()=>{
  const db=new PGlite();
  try{
    await db.exec("create role service_role");
    for(const file of ['store-fixture','studio-config','studio-shapes','studio-home','studio-releases','studio-design','studio-shopping','studio-engagement','studio-store-hours']){
      await db.exec(await readFile(new URL('../../qa/'+file+'.sql',import.meta.url),'utf8'));
    }
    const check=async(config)=>(await db.query('select public.valid_studio_store_hours($1) as valid',[config])).rows[0].valid;
    for(const bad of invalidConfigs()) assert.equal(await check(bad),false);
    await db.exec("set fixture.user_id='00000000-0000-0000-0000-000000000000'; set role anon");
    const read=async()=>(await db.query("select read_studio_config(1,'A') as config")).rows[0].config;
    const run=async(action,revision,seq,config)=>(await db.query(
      "select studio_workspace(1,'A',$1,$2,$3,$4) as workspace",[action,revision,seq,config])).rows[0].workspace;
    assert.deepEqual((await read()).store_hours,storeHoursDefaults);
    await assert.rejects(run('read',null,null,null),/permission denied/);
    await db.exec("reset role; set role authenticated; set fixture.user_id='00000000-0000-0000-0000-000000000001'");
    await assert.rejects(run('read',null,null,null),/Access denied/);
    await db.exec("set fixture.user_id='00000000-0000-0000-0000-000000000003'");
    const current=await read();
    const {store_hours: unusedHours,...oldClient}=current;
    assert.deepEqual(unusedHours,storeHoursDefaults);
    const hours=enabledHours();
    await assert.rejects(run('draft',0,0,{...oldClient,store_hours:invalidConfigs()[0]}),/studio_settings_valid_store_hours/);
    const draft=await run('draft',0,0,{...oldClient,store_hours:hours});
    assert.deepEqual(draft.draft.store_hours,hours);
    assert.deepEqual((await read()).store_hours,storeHoursDefaults);
    await assert.rejects(run('publish',0,0,oldClient),/Reload changes/);
    const publish=await run('publish',0,1,oldClient);
    assert.deepEqual(publish.live.store_hours,hours);
    assert.equal(publish.live.revision,1);
    assert.deepEqual(publish.history[0].config,current);
    const unrelated=await run('publish',1,2,oldClient);
    assert.deepEqual(unrelated.live.store_hours,hours);
    assert.deepEqual(unrelated.live.engagement,current.engagement);
    await run('publish',2,3,publish.history[0].config);
    assert.deepEqual((await read()).store_hours,storeHoursDefaults);
  }finally{await db.close();}
});

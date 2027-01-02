import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';

test('Studio RPC isolation, validation and revision guards',async()=>{
  const db=new PGlite();
  try {
    await db.exec(readFileSync('qa/store-fixture.sql','utf8'));
    await db.exec(readFileSync('qa/studio-config.sql','utf8'));
    await db.exec(readFileSync('qa/studio-shapes.sql','utf8'));
    await db.exec(readFileSync('qa/studio-home.sql','utf8'));
    const read=async()=> (await db.query("select read_studio_config(1,'A') as config")).rows[0].config;
    const save="select save_studio_config(1,'A',0,true,'Hello','#123456','#FFCC00','Serif',110,'Dark')";
    await db.exec('set role anon');
    assert.equal((await read()).revision,0);
    await assert.rejects(db.exec(save),/permission denied/);
    await assert.rejects(db.exec('select * from studio_settings'),/permission denied/);
    for(const id of [1,6,3]){
      await db.exec("reset role; set role authenticated; set fixture.user_id='00000000-0000-0000-0000-00000000000"+id+"'");
      if(id!==3) await assert.rejects(db.exec(save),/Access denied/);
    }
    await db.exec(save);
    await assert.rejects(db.exec(save),/Reload/);
    await assert.rejects(db.exec("select save_studio_config(1,'A',1,true,repeat('x',161),'#123456','#FFCC00','Serif',110,'Dark')"),/check constraint/);
    for(const bad of ['bad-color','bad-font','bad-scale','bad-mode']){
      const sql=save.replace("0,true","1,true").replace({'bad-color':'#123456','bad-font':'Serif','bad-scale':'110','bad-mode':'Dark'}[bad],bad==='bad-scale'?'999':bad);
      await assert.rejects(db.exec(sql),/check constraint/);
    }
    await db.exec(save.replace("0,true","1,true"));
    const shapes=save.replace('save_studio_config','save_studio_appearance')
      .replace('0,true','2,true').slice(0,-1)+",'Square','Circle','Rounded')";
    assert.equal((await read()).brand_shape,'Circle');
    await assert.rejects(db.exec(shapes.replace('Square','Triangle')),/check constraint/);
    assert.equal((await read()).revision,2);
    await db.exec(shapes);
    await assert.rejects(db.exec(shapes),/Reload/);
    const home=(await read()).home;
    const write=patch=>shapes.replace('save_studio_appearance','save_studio_home')
      .replace('2,true','3,true').slice(0,-1)+",'"+JSON.stringify({...home,...patch})+"'::jsonb)";
    for(const patch of [{popup:true},{columns:4},{title:''},{motion:'Bad'},{extra:1},{cart:null}]){
      await assert.rejects(db.exec(write(patch)),/check constraint/);
      assert.equal((await read()).revision,3);
    }
    const changes={title:'Market',columns:3,popup:true,message:'Hello',motion:'Scroll'};
    await db.exec(write(changes));
    await assert.rejects(db.exec(write(changes)),/Reload/);
    await db.exec('set role anon');
    await assert.rejects(db.exec(write(changes)),/permission denied/);
    await assert.rejects(db.exec(shapes),/permission denied/);
    assert.deepEqual(await read(),{version:1,revision:4,home:{...home,...changes},brand_shape:'Square',category_shape:'Circle',subcategory_shape:'Rounded',enabled:true,notice:'Hello',brand:'#123456',accent:'#FFCC00',font:'Serif',scale:110,mode:'Dark'});
    await db.exec('reset role');
    await db.exec(readFileSync('qa/studio-releases.sql','utf8'));
    await db.exec('set role authenticated');
    const run=async(action,rev,seq,config)=> (await db.query("select studio_workspace(1,'A',$1,$2,$3,$4) as result",[action,rev,seq,config])).rows[0].result;
    const original=await read();
    const config={...original,tools:{...original.tools,campaign:true,fee:25,maintenance:true}};
    await assert.rejects(run('publish',4,0,{...config,tools:{...config.tools,fee:-1}}),/check constraint/);
    assert.deepEqual((await run('draft',4,0,config)).draft,config);
    assert.deepEqual(await read(),original);
    await assert.rejects(run('publish',4,0,config),/Reload/);
    const result=await run('publish',4,1,config);
    assert.equal(result.live.tools.fee,25);
    assert.equal(result.draft,null);
    assert.deepEqual(result.history[0].config,original);
    await run('publish',5,2,result.history[0].config);
    assert.deepEqual(await read(),{...original,revision:6});
    await db.exec('set role anon');
    await assert.rejects(run('read',null,null,null),/permission denied/);
    await db.exec('reset role');
    await db.exec(readFileSync('qa/studio-design.sql','utf8'));
    await db.exec(readFileSync('ops/sql/studio_installed_icon_source.sql','utf8'));
    await db.exec('set role authenticated');
    const base=await read();
    const iconCheck=await db.query(
      "select valid_studio_design($1::jsonb) as good, valid_studio_design($2::jsonb) as bad",
      [JSON.stringify({...base.design,launcherLogo:'https://example.com/icon.png'}),
       JSON.stringify({...base.design,launcherLogo:'javascript:bad'})]);
    assert.deepEqual(iconCheck.rows[0],{good:true,bad:false});
    assert.deepEqual(base.design,JSON.parse(readFileSync('src/pages/studioDesign.json','utf8')));
    const design={...base.design,festOn:true,bannerOn:true,bannerStart:'2090-01-01T00:00',bannerEnd:'2090-01-02T00:00',columns:5,splash:true};
    for(const patch of [{nav:[]},{slides:[{title:'Offer',image:'',link:'//unsafe'}]},{gap:99},{bannerEnd:''},{logo:'javascript:bad'}]){
      await assert.rejects(run('publish',6,3,{...base,design:{...design,...patch}}),/check constraint/);
    }
    await run('draft',6,3,{...base,design});
    assert.deepEqual(await read(),base);
    const published=await run('publish',6,4,{...base,design});
    assert.equal(published.live.festival_active,true);
    assert.equal(published.live.banner_active,false);
    assert.deepEqual(published.live.design,design);
    await run('publish',7,5,published.history[0].config);
    assert.deepEqual((await read()).design,base.design);
    await db.exec('reset role');
    await db.exec(readFileSync('qa/studio-shopping.sql','utf8'));
    await db.exec('set role authenticated');
    const start=await read();
    assert.deepEqual(start.shopping,JSON.parse(readFileSync('src/pages/studioShopping.json','utf8')));
    const shopping={...start.shopping,slider:false,progress:true,terms:'Tea, Rice',bestColor:'#AABBCC',notify:true};
    for(const patch of [{position:'Bad'},{slider:'on'},{limit:0},{threshold:-1},{bestColor:'red'},{terms:','},{notifyLabel:''},{extra:true}]){
      await assert.rejects(run('publish',8,6,{...start,shopping:{...shopping,...patch}}),/check constraint/);
    }
    const draft=await run('draft',8,6,{...start,design,shopping});
    assert.deepEqual(await read(),start);
    const release=await run('publish',8,7,draft.draft);
    assert.deepEqual(release.live.shopping,shopping);
    assert.deepEqual(release.live.design,design);
    await run('publish',9,8,release.history[0].config);
    assert.deepEqual((await read()).shopping,start.shopping);
    assert.deepEqual((await read()).design,start.design);
    await db.exec("reset role; update companies set is_active=false where id=1");
    assert.equal(await read(),null);
  } finally { await db.close(); }
});

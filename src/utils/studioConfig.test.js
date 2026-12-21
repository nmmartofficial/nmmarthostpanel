import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';

test('Studio RPC isolation, validation and revision guards',async()=>{
  const db=new PGlite();
  try {
    await db.exec(readFileSync('qa/store-fixture.sql','utf8'));
    await db.exec(readFileSync('qa/studio-config.sql','utf8'));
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
    await db.exec('set role anon');
    assert.deepEqual(await read(),{version:1,revision:2,enabled:true,notice:'Hello',brand:'#123456',accent:'#FFCC00',font:'Serif',scale:110,mode:'Dark'});
    await db.exec("reset role; update companies set is_active=false where id=1");
    assert.equal(await read(),null);
  } finally { await db.close(); }
});

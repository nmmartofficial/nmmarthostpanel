import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';

test('two same-store devices share import and clear, with version protection and cross-store isolation',async()=>{
 const db=new PGlite();
 const file=p=>readFileSync(new URL(p,import.meta.url),'utf8');
 const one=async(sql,args=[])=>(await db.query(sql,args)).rows[0].value;
 const account=async n=>{await db.exec('reset role; set role authenticated');await db.query("select set_config('fixture.user_id',$1,false)",['00000000-0000-0000-0000-00000000000'+n]);};
 const read=(tenant=1,store='A')=>one('select mrp_strip_queue_exchange($1,$2) value',[tenant,store]);
 const write=(version,items,tenant=1,store='A')=>one('select mrp_strip_queue_exchange($1,$2,$3,$4::jsonb) value',[tenant,store,version,JSON.stringify(items)]);
 const queue=[{queueId:1,productId:1,name:'Fixture item',mrp:'25.00',quantity:2}];
 try{
   await db.exec(file('../store-fixture.sql'));
   await db.exec(file('./mrp-strip-shared-queue.sql'));
   await account(2);
   assert.deepEqual(await read(),{queue:[],revision:0,conflict:false});
   assert.deepEqual(await write(0,queue),{queue,revision:1,conflict:false});
   await account(3);
   assert.deepEqual(await read(),{queue,revision:1,conflict:false});
   assert.deepEqual(await write(1,[]),{queue:[],revision:2,conflict:false});
   await account(2);
   assert.deepEqual(await write(1,queue),{queue:[],revision:2,conflict:true});
   assert.deepEqual(await write(0,queue),{queue:[],revision:2,conflict:true});
   assert.deepEqual(await read(),{queue:[],revision:2,conflict:false});
   await assert.rejects(write(2,[{...queue[0],productId:2}]),/INVALID_ITEM/);
   await assert.rejects(write(2,[queue[0],queue[0]]),/INVALID_ITEM/);
   await assert.rejects(write(2,[{...queue[0],qrDataUrl:'unexpected'}]),/INVALID/);
   await assert.rejects(one('select queue value from mrp_strip_shared_queue'),/permission denied/);
   await account(5);
   await assert.rejects(read(),/ACCESS_DENIED/);
   assert.deepEqual(await read(2,'B'),{queue:[],revision:0,conflict:false});
   await account(1);
   await assert.rejects(read(),/ACCESS_DENIED/);
   await db.exec('reset role; set role anon');
   await assert.rejects(read(),/permission denied/);
 } finally {await db.close();}
});

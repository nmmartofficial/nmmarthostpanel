import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';

test('the selective publish RPC preserves the remaining draft or rolls back both steps',async()=>{
 const db=new PGlite();
 try{
 await db.exec(`
 CREATE ROLE anon;
 CREATE ROLE authenticated;
 CREATE TABLE public.test_workspace(scope bigint primary key,revision integer,seq bigint,live jsonb,draft jsonb);
 INSERT INTO public.test_workspace VALUES (1,3,4,'{"banner":"old","cards":"old"}','{"banner":"new","cards":"new"}');
 CREATE FUNCTION public.studio_workspace(bigint,text,text,integer,bigint,jsonb) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
 DECLARE r public.test_workspace;
 BEGIN
   IF $1<>1 OR $2<>'NMM001' THEN RAISE EXCEPTION 'denied' USING ERRCODE='42501'; END IF;
   SELECT * INTO r FROM public.test_workspace WHERE scope=$1 FOR UPDATE;
   IF $4<>r.revision OR $5<>r.seq THEN RAISE EXCEPTION 'Reload changes'; END IF;
   IF $6 ? 'invalid' THEN RAISE EXCEPTION 'Invalid config'; END IF;
   IF $3='publish' THEN
     UPDATE public.test_workspace SET revision=revision+1,seq=seq+1,live=$6,draft=null WHERE scope=$1 RETURNING * INTO r;
   ELSIF $3='draft' THEN
     UPDATE public.test_workspace SET seq=seq+1,draft=$6 WHERE scope=$1 RETURNING * INTO r;
   ELSE RAISE EXCEPTION 'bad operation';
   END IF;
   RETURN jsonb_build_object('live',r.live||jsonb_build_object('revision',r.revision),'seq',r.seq,'draft',r.draft);
 END $$;
 REVOKE ALL ON FUNCTION public.studio_workspace(bigint,text,text,integer,bigint,jsonb) FROM PUBLIC;
 GRANT EXECUTE ON FUNCTION public.studio_workspace(bigint,text,text,integer,bigint,jsonb) TO authenticated;
 `);
 await db.exec(readFileSync(new URL('./studio-publish-selected.sql',import.meta.url),'utf8'));
 const run=(tenant,rev,seq,published,rest)=>db.query(
   "select public.studio_publish_selected($1,'NMM001',$2,$3,$4::jsonb,$5::jsonb) as result",
   [tenant,rev,seq,JSON.stringify(published),JSON.stringify(rest)]);
 await db.exec('SET ROLE anon');
 await assert.rejects(run(1,3,4,{banner:'new',cards:'old'},{banner:'new',cards:'new'}),/permission denied/);
 await db.exec('SET ROLE authenticated');
 await assert.rejects(run(2,3,4,{banner:'new',cards:'old'},{banner:'new',cards:'new'}),/denied/);
 await assert.rejects(run(1,3,3,{banner:'new',cards:'old'},{banner:'new',cards:'new'}),/Reload changes/);
 await assert.rejects(run(1,3,4,{banner:'new',cards:'old'},{invalid:true}),/Invalid config/);
 const {rows}=await run(1,3,4,{banner:'new',cards:'old'},{banner:'new',cards:'new'});
 assert.deepEqual(rows[0].result.live,{banner:'new',cards:'old',revision:4});
 assert.deepEqual(rows[0].result.draft,{banner:'new',cards:'new'});
 assert.equal(rows[0].result.seq,6);
 }finally{await db.close();}
});

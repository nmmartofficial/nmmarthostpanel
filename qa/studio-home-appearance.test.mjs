import {PGlite} from '@electric-sql/pglite';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const db=new PGlite();
const one=async(sql,args=[])=>(await db.query(sql,args)).rows[0].v;
try {
  await db.exec('create role anon; create role authenticated;');
  if(process.env.STUDIO_VALIDATOR_FIXTURE)await db.exec(readFileSync(process.env.STUDIO_VALIDATOR_FIXTURE,'utf8'));
  else await db.exec(`create function public.valid_studio_design(d jsonb) returns boolean language plpgsql immutable as $$
begin
 if d ? 'launcherIcon' then return false; end if;
 return d->>'ok'='yes';
end $$;`);
  const hash=await one("select md5(replace(pg_get_functiondef('public.valid_studio_design(jsonb)'::regprocedure),chr(13),'')) v");
  const sql=readFileSync(new URL('./studio-home-appearance.sql',import.meta.url),'utf8');
  await db.exec(sql.replace('2ae319412992f3be59f83fa4af4a3445',hash));
  const base=process.env.STUDIO_VALIDATOR_FIXTURE?await one('select studio_design_defaults() v'):{ok:'yes'};
  const valid=async a=>one('select valid_studio_design($1::jsonb) v',[JSON.stringify({...base,homeAppearance:a})]);
  assert.equal(await valid({version:1,base:{color:'#123abc',buttonShape:'pill'},sections:{categories:{image:'https://example.com/bg.png',shade:25}},
    items:{categories:{'12':{text:'#000000',showLabel:false}}}}),true);
  for(const a of [{version:2},{version:1,base:{image:'javascript:alert(1)'}},{version:1,base:{shade:81}},
    {version:1,sections:{unknown:{}}},{version:1,items:{categories:{bad:{}}}},{version:1,base:{buttonShape:'invalid'}}])
    assert.equal(await valid(a),false);
  assert.equal(await one('select valid_studio_design($1::jsonb) v',[JSON.stringify(base)]),true);
  assert.equal(await one('select valid_studio_design($1::jsonb) v',[JSON.stringify({...base,unknown:'x'})]),false);
  console.log('PASS: home appearance validation and existing design compatibility.');
} finally {await db.close();}

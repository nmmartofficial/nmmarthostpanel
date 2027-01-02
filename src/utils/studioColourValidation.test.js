import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';

test('database accepts row colours and section headings without accepting invalid styles',async()=>{
  const db=new PGlite();
  try{
    const fixture=readFileSync('qa/studio-home-appearance.sql','utf8').split('-- Extend the existing validator')[0];
    await db.exec(fixture+'\ncommit;');
    await db.exec(readFileSync('ops/sql/studio_home_colour_validation.sql','utf8'));
    const check=async value=>(await db.query('select public.valid_studio_home_appearance($1::jsonb) as ok',[JSON.stringify(value)])).rows[0].ok;
    assert.equal(await check({version:1,categoryRows:['#e5f1ff',null],brandRows:['#123456'],
      sections:{categories:{title:'Categories',spacing:'Compact'}},
      items:{categories:{'1':{color:'#123456'},'2':{color:'#abcdef'}}}}),true);
    for(const bad of [
      {categoryRows:['red']},{brandRows:'bad'},{categoryRows:Array(14).fill('#123456')},
      {sections:{categories:{spacing:'Wrong'}}},{sections:{categories:{title:'x'.repeat(61)}}}
    ])assert.equal(await check({version:1,...bad}),false);
  }finally{await db.close();}
});

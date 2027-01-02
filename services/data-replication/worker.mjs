import pg from 'pg';
import {readFile} from 'node:fs/promises';
import {ident,qualified,hash,decision,dependencyOrder} from './core.mjs';

const env=process.env, apply=env.SYNC_APPLY==='true';
const schemas=(env.SYNC_SCHEMAS||'public,nm_settlement,nm_credit,nm_order_history,nm_shortage').split(',').map(s=>s.trim()).filter(Boolean);
const forbidden=new Set(['pg_catalog','information_schema','vault','extensions','storage','realtime','net','cron','nm_replication']);
if(schemas.some(s=>forbidden.has(s)||s.startsWith('pg_')))throw Error('Unsupported schema');
function connect(url){
  if(!url)throw Error('Both database URLs are required');
  const u=new URL(url), local=['localhost','127.0.0.1','[::1]'].includes(u.hostname);
  if(!['postgres:','postgresql:'].includes(u.protocol))throw Error('Invalid database URL');
  // Avoid URL sslmode overriding certificate verification.
  for(const k of ['sslmode','sslcert','sslkey','sslrootcert'])u.searchParams.delete(k);
  return new pg.Client({connectionString:u.toString(),ssl:local?false:{rejectUnauthorized:true},connectionTimeoutMillis:10000});
}
const source=connect(env.SOURCE_DATABASE_URL), target=connect(env.TARGET_DATABASE_URL);
const dbLocation=value=>{const u=new URL(value);return [u.hostname,u.port||'5432',u.pathname].join(':');};
if(dbLocation(env.SOURCE_DATABASE_URL)===dbLocation(env.TARGET_DATABASE_URL))throw Error('Source and target must differ');
const log=(event,details={})=>console.log(JSON.stringify({at:new Date().toISOString(),event,...details}));
let allowed={};
if(env.SYNC_POLICY_FILE)allowed=JSON.parse(await readFile(env.SYNC_POLICY_FILE,'utf8')).tables||{};
if(apply&&!env.SYNC_POLICY_FILE)throw Error('Apply requires an explicit reviewed table policy');

async function inventory(db){
  const r=await db.query(`SELECT n.nspname schema,c.relname table_name,a.attname column_name,
    format_type(a.atttypid,a.atttypmod) type,a.attgenerated generated,a.attidentity identity,
    COALESCE(array_position(i.indkey::smallint[],a.attnum::smallint),-1) pk_position
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped
    LEFT JOIN pg_index i ON i.indrelid=c.oid AND i.indisprimary
    WHERE n.nspname=ANY($1) AND c.relkind IN ('r','p') AND NOT c.relispartition
    ORDER BY n.nspname,c.relname,a.attnum`,[schemas]);
  const out=new Map();
  for(const x of r.rows){const name=x.schema+'.'+x.table_name;
    if(!out.has(name))out.set(name,{name,schema:x.schema,table:x.table_name,columns:[]});
    out.get(name).columns.push(x);
  }
  for(const t of out.values())t.pk=t.columns.filter(c=>c.pk_position>=0).sort((a,b)=>a.pk_position-b.pk_position).map(c=>c.column_name);
  return out;
}
async function setupLedger(){
  await target.query(`CREATE SCHEMA IF NOT EXISTS nm_replication;
    REVOKE ALL ON SCHEMA nm_replication FROM PUBLIC;
    CREATE TABLE IF NOT EXISTS nm_replication.rows (
      table_name text NOT NULL, key_hash text NOT NULL, source_hash text NOT NULL,
      target_hash text NOT NULL, checked_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY(table_name,key_hash));
    REVOKE ALL ON nm_replication.rows FROM PUBLIC;`);
}
async function syncTable(t,ledger){
  const q=qualified(t.schema,t.table), pk=t.pk, cols=t.columns.filter(c=>!c.generated).map(c=>c.column_name);
  const predicate=pk.map(k=>`t.${ident(k)} IS NOT DISTINCT FROM r.${ident(k)}`).join(' AND ');
  const keyExpr=`jsonb_build_array(${pk.map(k=>'s.'+ident(k)).join(',')})::text`;
  const writable=cols.filter(c=>!pk.includes(c)&&!t.columns.find(x=>x.column_name===c).identity);
  const projection=cols.map(ident).join(',');
  const selectCols=cols.map(c=>'r.'+ident(c)).join(',');
  const counts={match:0,insert:0,update:0,conflict:0,error:0};
  await source.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  try{
    for(let offset=0;;offset+=100){
      const page=await source.query(`SELECT to_jsonb(s)::text row_data, ${keyExpr} row_key FROM ${q} s ORDER BY ${pk.map(k=>'s.'+ident(k)).join(',')} LIMIT 100 OFFSET $1`,[offset]);
      for(const row of page.rows){
        const sh=hash(row.row_data), kh=hash(row.row_key);
        await target.query('BEGIN');
        try{
          if(apply)await target.query('SELECT pg_advisory_xact_lock(hashtext($1),hashtext($2))',[t.name,kh]);
          const found=await target.query(`SELECT to_jsonb(t)::text row_data FROM ${q} t, jsonb_populate_record(NULL::${q},$1::jsonb) r WHERE ${predicate}${apply?' FOR UPDATE OF t':''}`,[row.row_data]);
          const th=found.rows.length?hash(found.rows[0].row_data):null;
          const prior=ledger?(await target.query('SELECT source_hash,target_hash FROM nm_replication.rows WHERE table_name=$1 AND key_hash=$2',[t.name,kh])).rows[0]:null;
          const action=decision(sh,th,prior);
          if(apply&&['insert','update','match'].includes(action)){
            if(action==='insert')await target.query(`INSERT INTO ${q} (${projection}) OVERRIDING SYSTEM VALUE SELECT ${selectCols} FROM jsonb_populate_record(NULL::${q},$1::jsonb) r`,[row.row_data]);
            if(action==='update'){
              if(!writable.length)throw Error('No writable columns');
              await target.query(`UPDATE ${q} t SET ${writable.map(c=>ident(c)+'=r.'+ident(c)).join(',')} FROM jsonb_populate_record(NULL::${q},$1::jsonb) r WHERE ${predicate}`,[row.row_data]);
            }
            if(action!=='match'){
              const check=await target.query(`SELECT to_jsonb(t)::text row_data FROM ${q} t, jsonb_populate_record(NULL::${q},$1::jsonb) r WHERE ${predicate}`,[row.row_data]);
              if(!check.rows.length||hash(check.rows[0].row_data)!==sh)throw Error('Post-write verification failed');
            }
            await target.query(`INSERT INTO nm_replication.rows(table_name,key_hash,source_hash,target_hash) VALUES($1,$2,$3,$3)
              ON CONFLICT(table_name,key_hash) DO UPDATE SET source_hash=excluded.source_hash,target_hash=excluded.target_hash,checked_at=now()`,[t.name,kh,sh]);
          }
          await target.query('COMMIT');counts[action]++;
        }catch(e){await target.query('ROLLBACK');counts.error++;log('row_error',{table:t.name,code:e.code||'verification',keyHash:kh});}
      }
      if(page.rows.length<100)break;
    }
    await source.query('COMMIT');
  }catch(e){await source.query('ROLLBACK');throw e;}
  log('table_result',{table:t.name,...counts});
  return counts;
}
async function run(){
  await source.connect();await target.connect();
  await source.query("SET TIME ZONE 'UTC'");await target.query("SET TIME ZONE 'UTC'");
  const a=await inventory(source), b=await inventory(target);
  const fk=await source.query(`SELECT ns.nspname||'.'||c.relname child, np.nspname||'.'||p.relname parent
    FROM pg_constraint f JOIN pg_class c ON c.oid=f.conrelid JOIN pg_namespace ns ON ns.oid=c.relnamespace
    JOIN pg_class p ON p.oid=f.confrelid JOIN pg_namespace np ON np.oid=p.relnamespace WHERE f.contype='f'`);
  const {ordered,blocked}=dependencyOrder([...a.values()],fk.rows);
  for(const name of blocked)log('blocked_cycle',{table:name});
  if(apply)await setupLedger();
  const ledger=(await target.query("SELECT to_regclass('nm_replication.rows') IS NOT NULL present")).rows[0].present;
  let incomplete=blocked.length;
  for(const t of ordered){
    const other=b.get(t.name);
    const shape=x=>JSON.stringify(x?.columns.map(c=>[c.column_name,c.type,c.generated,c.identity,c.pk_position]));
    if(!other||!t.pk.length||shape(t)!==shape(other)){log('blocked_schema',{table:t.name});incomplete++;continue;}
    if(apply&&allowed[t.name]?.reviewed!==true){log('not_approved',{table:t.name});incomplete++;continue;}
    try{const c=await syncTable(t,ledger);if(c.conflict||c.error||(!apply&&(c.insert||c.update)))incomplete++;}
    catch(e){log('table_error',{table:t.name,code:e.code||'unknown'});incomplete++;}
  }
  for(const name of b.keys())if(!a.has(name)){log('target_only_table',{table:name});incomplete++;}
  log('cycle_complete',{mode:apply?'apply':'read-only',incomplete});
  return incomplete;
}
try{const incomplete=await run();if(incomplete)process.exitCode=2;}
catch(e){log('cycle_failed',{code:e.code||'configuration_or_connection'});process.exitCode=1;}
finally{await Promise.allSettled([source.end(),target.end()]);}

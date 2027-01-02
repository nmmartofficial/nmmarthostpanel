import {spawn} from 'node:child_process';
import {mkdir,writeFile,rename} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const dir=path.resolve(process.env.SYNC_STATE_DIR||'./state');
const interval=Number(process.env.SYNC_INTERVAL_SECONDS||900);
if(!Number.isSafeInteger(interval)||interval<60)throw Error('Invalid sync interval');
await mkdir(dir,{recursive:true,mode:0o700});
const statusPath=path.join(dir,'status.json');
async function status(value){const tmp=statusPath+'.tmp';await writeFile(tmp,JSON.stringify(value),{mode:0o600});await rename(tmp,statusPath);}
function run(file){return new Promise(resolve=>{
  const child=spawn(process.execPath,[fileURLToPath(new URL(file,import.meta.url))],{stdio:'inherit'});
  child.on('error',()=>resolve(1));child.on('exit',code=>resolve(code??1));
});}
for(;;){
  const startedAt=new Date().toISOString();
  await status({state:'running',startedAt,mode:process.env.SYNC_APPLY==='true'?'apply':'read-only'});
  const database=await run('./worker.mjs');
  const storage=process.env.SYNC_STORAGE_ENABLED==='true'?await run('./storage.mjs'):null;
  await status({state:database===0&&(storage===null||storage===0)?'ok':'attention',startedAt,
    finishedAt:new Date().toISOString(),databaseExit:database,storageExit:storage,
    mode:process.env.SYNC_APPLY==='true'?'apply':'read-only'});
  await new Promise(r=>setTimeout(r,interval*1000));
}

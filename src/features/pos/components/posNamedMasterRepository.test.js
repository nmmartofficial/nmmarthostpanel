import test from 'node:test';
import assert from 'node:assert/strict';
import {createPosNamedMasterRepository,NAMED_MASTER_KINDS} from './posNamedMasterRepository.js';
const user={role:'admin',tenant_id:1,company_code:'NMM001',is_active:true};
const base={id:'ac50a2df-78c4-4be5-9fd1-430919653503',tenant_id:1,company_code:'NMM001',kind:'size',name:'Shelf size',revision:1,is_active:true};
function mock(response) {
  const calls=[];
  const query={then:(resolve,reject)=>Promise.resolve(response).then(resolve,reject)};
  for(const method of ['from','select','eq','order','insert','update','maybeSingle']) query[method]=(...args)=>{calls.push([method,...args]);return query;};
  return {query,calls};
}
test('all named master requests always use the verified store/type scope',async()=>{
 assert.deepEqual(NAMED_MASTER_KINDS,['size','branch','counter','customer_type']);
 const {query,calls}=mock({data:[base]});
 const repo=createPosNamedMasterRepository(query,user,'size');
 assert.equal((await repo.list())[0].id,base.id);
 assert.deepEqual(calls.filter(([key])=>key==='eq'),[
   ['eq','tenant_id','1'],['eq','company_code','NMM001'],['eq','kind','size']
 ]);
 assert.throws(()=>createPosNamedMasterRepository(query,{...user,role:'cashier'},'size'));
 assert.throws(()=>createPosNamedMasterRepository(query,user,'unrecognized'));
});
test('deactivate does not issue DELETE, and stale versions are never reported saved',async()=>{
 let {query,calls}=mock({data:{...base,revision:2,is_active:false}});
 const repo=createPosNamedMasterRepository(query,user,'size');
 assert.equal((await repo.deactivate(base)).is_active,false);
 assert.ok(calls.some(([key,payload])=>key==='update'&&payload.is_active===false));
 assert.ok(calls.some(([key,field,value])=>key==='eq'&&field==='revision'&&value===1));
 ({query}=mock({data:null}));
 await assert.rejects(createPosNamedMasterRepository(query,user,'size').save('Renamed',base),/record changed/);
});
test('accept printer labels for counter records only and reject cross-store responses',async()=>{
 const {query,calls}=mock({data:{...base,kind:'counter',printer_label:'Receipt counter'}});
 const saved=await createPosNamedMasterRepository(query,user,'counter').save('Front counter',null,'Receipt counter');
 assert.equal(saved.printer_to,'Receipt counter');
 assert.ok(calls.some(([method,row])=>method==='insert'&&row.printer_label==='Receipt counter'));
 await assert.rejects(createPosNamedMasterRepository(query,user,'size').save('Full',null,'Printer'),/printer label/);
 await assert.rejects(createPosNamedMasterRepository(query,user,'size').list(),/valid master records/);
});

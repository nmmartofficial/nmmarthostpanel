import test from 'node:test';
import assert from 'node:assert/strict';
import {masterStatusField,selectedMasterStatusRows,confirmedMasterStatus,mainCategoryMatches,confirmedCategoryImpact} from './masterStatus.js';

test('unsupported Master records do not expose row or bulk status actions',()=>{
 const rows=[{id:1,is_active:false},{id:2,is_allowed:true},{id:3,amount:10},{id:4,is_active:null}];
 assert.equal(masterStatusField(rows[0]),'is_active');
 assert.equal(masterStatusField(rows[1]),'is_allowed');
 assert.equal(masterStatusField(rows[2]),null);
 assert.equal(masterStatusField(rows[3]),null);
 assert.deepEqual(selectedMasterStatusRows(rows,[1,2]),rows.slice(0,2));
 assert.deepEqual(selectedMasterStatusRows(rows,[1,3]),[]);
 assert.deepEqual(selectedMasterStatusRows(rows,[1,5]),[]);
});
test('status confirmations require the expected row and boolean',()=>{
 const result={success:true,data:{id:1,is_active:false}};
 assert.equal(confirmedMasterStatus(result,'1','is_active',false),true);
 assert.equal(confirmedMasterStatus(result,2,'is_active',false),false);
 assert.equal(confirmedMasterStatus(result,1,'is_active',true),false);
 assert.equal(confirmedMasterStatus({success:true,data:null},1,'is_active',false),false);
 assert.equal(mainCategoryMatches({is_active:false},'inactive'),true);
 assert.equal(mainCategoryMatches({is_active:false,is_deleted:true},'all'),false);
 const snapshot={id:'9',active:false,products:{count:0,names:[]},subcategories:{count:0,names:[]}};
 assert.equal(confirmedCategoryImpact(snapshot,9,false),true);
 assert.equal(confirmedCategoryImpact(snapshot,9,true),false);
});

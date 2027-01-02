import test from 'node:test';
import assert from 'node:assert/strict';
import {validateCatalogWrite,confirmedCatalogWrite} from './catalog-write.mjs';
const input={table:'products',recordId:'123',destination:'both',revision:'r1',
  operationId:'00000000-0000-4000-8000-000000000000',patch:{name:'Updated'}};
test('accepts catalog changes and rejects financial or identity changes',()=>{
  assert.ok(validateCatalogWrite(input));
  assert.equal(validateCatalogWrite({...input,table:'orders'}),null);
  assert.equal(validateCatalogWrite({...input,patch:{id:2}}),null);
  assert.equal(validateCatalogWrite({...input,revision:''}),null);
});
test('both destinations must be verified for the same operation',()=>{
  const proof={operationId:input.operationId,status:'committed',verifiedDestinations:['primary']};
  assert.equal(confirmedCatalogWrite(proof,input),false);
  assert.equal(confirmedCatalogWrite({...proof,verifiedDestinations:['primary','standby']},input),true);
});

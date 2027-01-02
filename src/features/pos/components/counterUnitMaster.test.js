import test from 'node:test';
import assert from 'node:assert/strict';
import {canManageCounterUnits,counterUnitName,currentCounterUnit,hasLinkedCounterUnit} from './counterUnitMaster.js';
const row={id:4,name:'Kg',short_name:'Kilo',symbol:'kg',updated_at:'2027-01-02T07:00:00Z',is_active:true};
test('unit master does not introduce duplicate names, codes, symbols or unscoped access',()=>{
 assert.equal(counterUnitName(' Pack of  2 ',[row]),'Pack of 2');
 assert.throws(()=>counterUnitName(' kilo ',[row]),/already exists/);
 assert.equal(counterUnitName('Kg',[row],row),'Kg');
 assert.equal(canManageCounterUnits({role:'admin',tenant_id:1,company_code:'NMM001'}),true);
 assert.equal(canManageCounterUnits({role:'cashier',tenant_id:1,company_code:'NMM001'}),false);
 assert.equal(canManageCounterUnits({role:'admin',tenant_id:1,company_code:''}),false);
});
test('unit changes are stopped if metadata changed or product references the unit name or code',()=>{
 assert.equal(currentCounterUnit([row],row),row);
 assert.throws(()=>currentCounterUnit([{...row,updated_at:'newer'}],row),/unit changed/);
 assert.throws(()=>currentCounterUnit([{...row,is_active:false}],row),/unit changed/);
 assert.equal(hasLinkedCounterUnit(row,[{unitcode:' kilo '}]),true);
 assert.equal(hasLinkedCounterUnit(row,[{unit_name:'Nos'}]),false);
});

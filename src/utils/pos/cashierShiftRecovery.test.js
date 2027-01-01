import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readPendingShiftClose, markPendingShiftClose, clearPendingShiftClose, confirmedShiftOperation, shiftCloseTarget} from './cashierShiftRecovery.js';

test('closing recovery survives a refresh, is cashier-scoped and cannot switch targets',()=>{
  const state=new Map();
  const storage={getItem:k=>state.get(k)??null,setItem:(k,v)=>state.set(k,v),removeItem:k=>state.delete(k)};
  markPendingShiftClose('cashier-a',17,storage);
  assert.equal(readPendingShiftClose('cashier-a',storage),'17');
  assert.equal(readPendingShiftClose('cashier-b',storage),null);
  assert.throws(()=>markPendingShiftClose('cashier-a',18,storage));
  clearPendingShiftClose('cashier-a',18,storage);
  assert.equal(shiftCloseTarget(readPendingShiftClose('cashier-a',storage)),17);
  clearPendingShiftClose('cashier-a',17,storage);
  assert.equal(readPendingShiftClose('cashier-a',storage),null);
  assert.equal(shiftCloseTarget('9007199254740993'),'9007199254740993');
  assert.equal(readPendingShiftClose('cashier-a',{}),false);
});
test('confirm only exact closing cash, original shift and matching signed variance',()=>{
  const parameters={p_shift_id:17,p_counted_cash:95.01};
  const row={id:'17',status:'closed',expected_cash:'100.00',closing_cash:'95.01',variance:'-4.99',closed_at:'2027-01-01T09:00:00Z'};
  const confirm=(result)=>confirmedShiftOperation('pos_cashier_shift_close',parameters,result);
  assert.equal(confirm(row),true);
  for(const changed of [{id:18},{variance:'4.99'},{expected_cash:null},{closing_cash:'95.00'},{status:'open'},{closed_at:null}]) {
    assert.equal(confirm({...row,...changed}),false);
  }
});
test('confirm opening and withdrawals only with their exact requested amounts and scope',()=>{
  assert.equal(confirmedShiftOperation('pos_cashier_shift_open',{p_opening_cash:0},{id:17,status:'open',opening_cash:0}),true);
  assert.equal(confirmedShiftOperation('pos_cashier_shift_open',{p_opening_cash:0},{id:17,status:'open',opening_cash:null}),false);
  const p={p_shift_id:17,p_movement_type:'cash_out',p_amount:5};
  const row={id:41,shift_id:17,movement_type:'cash_out',amount:'5.00'};
  assert.equal(confirmedShiftOperation('pos_cashier_shift_record_movement',p,row),true);
  assert.equal(confirmedShiftOperation('pos_cashier_shift_record_movement',p,{...row,shift_id:18}),false);
});

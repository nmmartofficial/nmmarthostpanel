import test from 'node:test';
import assert from 'node:assert/strict';
import { switchHeldCart } from './heldCartSwitch.js';

const request = { bill: { id: 'stable-target' } };
const response = { cart: [{ id: 23 }], customerInfo: {} };

test('hold is confirmed before claiming the target', async () => {
  const calls = [];
  assert.equal(await switchHeldCart(request, 'hold', {
    holdCurrent: async () => { calls.push('hold'); return true; },
    restore: async bill => { calls.push(bill.id); return response; },
    replace: data => { assert.deepEqual(data,response); calls.push('replace'); }
  }),null);
  assert.deepEqual(calls,['hold','stable-target','replace']);
});
test('unconfirmed save does not claim or replace', async () => {
  const result = await switchHeldCart(request,'hold',{
    holdCurrent: async () => false,
    restore: () => assert.fail('must not claim'),
    replace: () => assert.fail('must not replace')
  });
  assert.equal(result.locked,true);
  assert.equal(result.bill.id,request.bill.id);
});
test('successful hold followed by failure retries target without holding twice',async () => {
  const first=await switchHeldCart(request,'hold',{
    holdCurrent: async () => true,
    restore: async () => { throw new Error('lost response'); },
    replace: () => assert.fail('must not replace')
  });
  assert.equal(first.heldCurrent,true);
  assert.equal(first.locked,true);
  assert.equal(await switchHeldCart(first,'hold',{
    holdCurrent: () => assert.fail('do not hold twice'),
    restore: async bill => { assert.equal(bill.id,request.bill.id); return response; },
    replace: () => {}
  }),null);
});
test('discard choice retains current cart on restore failure',async()=>{
  const outcome=await switchHeldCart(request,'discard',{
    holdCurrent: () => assert.fail(),
    restore: async()=>{throw new Error('POS_HELD_BILL_NOT_AVAILABLE');},
    replace: ()=>assert.fail('must not clear current cart')
  });
  assert.equal(outcome.locked,false);
  assert.match(outcome.error,/not been cleared/);
});
test('empty restore response cannot clear cart',async()=>{
  const outcome=await switchHeldCart(request,'discard',{
    holdCurrent: ()=>assert.fail(),
    restore: async()=>({cart:[]}),
    replace: ()=>assert.fail('must not clear current cart')
  });
  assert.equal(outcome.locked,true);
});

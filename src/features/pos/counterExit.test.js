import test from 'node:test';
import assert from 'node:assert/strict';
import { exitCounter } from './counterExit.js';

test('empty counter exits immediately; an active or unsettled bill needs a safe decision', async () => {
  let exits = 0;
  const exit = () => exits++;
  assert.equal(await exitCounter({choice:'empty',itemCount:2,exit}),'blocked');
  assert.equal(await exitCounter({choice:'discard',locked:true,itemCount:2,exit}),'blocked');
  assert.equal(exits,0);
  assert.equal(await exitCounter({choice:'empty',itemCount:0,exit}),'exited');
  assert.equal(exits,1);
});

test('hold and exit waits for a confirmed backend hold and keeps items on failure', async () => {
  let resolve, exits = 0;
  const exit = () => exits++;
  const pending = exitCounter({
    choice:'hold',itemCount:3,exit,
    hold: ({focusAfter}) => {
      assert.equal(focusAfter,false);
      return new Promise(r => {resolve = r;});
    }
  });
  assert.equal(exits,0);
  resolve(false);
  assert.equal(await pending,'hold_failed');
  assert.equal(exits,0);
  assert.equal(await exitCounter({choice:'hold',itemCount:3,exit,hold: async () => true}),'exited');
  assert.equal(exits,1);
});

test('explicit discard exits without a hold or sale', async () => {
  let exits = 0;
  assert.equal(await exitCounter({choice:'discard',itemCount:3,exit:()=>exits++,hold:()=>assert.fail('Unexpected hold')}),'exited');
  assert.equal(exits,1);
});

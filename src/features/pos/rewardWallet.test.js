import test from 'node:test';
import assert from 'node:assert/strict';
import { rewardPointsValue } from './rewardWallet.js';
test('converts whole points at exactly ten paise each',() => {
  assert.deepEqual(rewardPointsValue('100'),{count:100,credit:10});
  assert.deepEqual(rewardPointsValue('101'),{count:101,credit:10.1});
  for (const raw of ['0','-5','0.25','1e2','2147483648','']) assert.equal(rewardPointsValue(raw),null);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { editCounterQuantity, readCounterQuantity } from './counterKeypad.js';

test('loose weights are exact quantities, never additions to the previous quantity', () => {
  for (const raw of ['.25','.250','0.250']) assert.equal(readCounterQuantity(raw),0.25);
  assert.equal(readCounterQuantity('.125'),0.125);
  assert.equal(readCounterQuantity('0'),null);
  assert.equal(readCounterQuantity('0.0001'),null);
  assert.equal(readCounterQuantity('1e3'),null);
  assert.equal(readCounterQuantity('1234567890'),null);
});
test('decimal, backspace and input width and precision guards', () => {
  assert.equal(editCounterQuantity('', '.'),'0.');
  assert.equal(editCounterQuantity('0.25','0'),'0.250');
  assert.equal(editCounterQuantity('0.250','5'),'0.250');
  assert.equal(editCounterQuantity('0.250','<-'),'0.25');
  assert.equal(editCounterQuantity('0.25','.'),'0.25');
});

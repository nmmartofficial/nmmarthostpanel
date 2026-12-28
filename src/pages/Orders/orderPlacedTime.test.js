import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatOrderPlacedTime } from './orderPlacedTime.js';

test('shows order placement time using India time, including the next calendar day', () => {
  assert.deepEqual(formatOrderPlacedTime('2026-12-27T19:45:00+00:00'), {
    time:'1:15 AM IST',date:'28 Dec 2026',iso:'2026-12-27T19:45:00.000Z',
  });
});

test('formats incoming PostgreSQL timestamps with timezone and precision', () => {
  assert.equal(formatOrderPlacedTime('2026-12-28T11:19:50.123456+05:30')?.time,'11:19 AM IST');
});

test('does not invent a placement time for missing, invalid, or unzoned data', () => {
  for (const input of [null,undefined,0,'2026-12-28','2026-12-28T11:20:00','not-a-date']) assert.equal(formatOrderPlacedTime(input),null);
});

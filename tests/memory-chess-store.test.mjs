/* views/memory-chess: saved progress, including when storage is full, blocked or corrupt. */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load } from './fixtures/memory-chess-load.mjs';

const data = new Map();
global.localStorage = {
  getItem: k => (data.has(k) ? data.get(k) : null),
  setItem: (k, v) => data.set(k, String(v)),
  removeItem: k => data.delete(k),
};
const Store = load('store');
test.beforeEach(() => data.clear());

test('records attempts, streaks and summaries', () => {
  for (const ok of [true, true, false, true]) Store.record('squares', { ok, ms: 1000, sq: 'e4' });
  assert.deepEqual(Store.streak('squares'), { now: 1, best: 2 });
  const s = Store.summarize(Store.attempts('squares'));
  assert.deepEqual([s.total, s.right, s.accuracy, s.ms], [4, 3, 0.75, 1000]);
  assert.equal(Store.bySquare(Store.attempts('squares')).e4.accuracy, 0.75);
  assert.equal(Store.summarize([]).accuracy, null);
});

test('groups attempts by calendar day', () => {
  const day = 864e5, now = Date.now();
  Store.record('moves', { t: now - 2 * day, ok: true });
  Store.record('moves', { t: now, ok: false });
  Store.record('moves', { t: now, ok: true });
  assert.deepEqual(Store.byDay(Store.attempts('moves')).map(d => d.accuracy), [1, 0.5]);
});

test('clearing stats keeps settings', () => {
  Store.record('hunt', { ok: true });
  Store.write('aids:hunt', { board: true });
  Store.clearStats();
  assert.equal(Store.attempts('hunt').length, 0);
  assert.equal(Store.streak('hunt').best, 0);
  assert.deepEqual(Store.read('aids:hunt'), { board: true });
});

test('keeps working when storage is full, blocked or corrupt', () => {
  data.set('memory-chess:log:route', '{broken');
  assert.deepEqual(Store.attempts('route'), []);
  const setItem = localStorage.setItem;
  localStorage.setItem = () => { throw new Error('QuotaExceededError'); };
  Store.record('route', { ok: true });
  assert.equal(Store.attempts('route').length, 1);
  localStorage.setItem = setItem;
});

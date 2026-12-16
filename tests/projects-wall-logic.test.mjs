import test from 'node:test';
import assert from 'node:assert/strict';
import { buildWall, GROUPS, LARGE_COUNT } from '../views/projects/logic.js';
import { projects } from '../components/project-data.js';
import { FEATURED } from '../components/projects-index/logic.js';

/* Minimal registry in insertion order (oldest first), mirroring project-data.js. */
const registry = {
  oldJob: { category: 'professional', title: 'Old Job' },
  paper: { category: 'academic', title: 'Paper' },
  toy: { category: 'passion', title: 'Toy' },
  star: { category: 'passion', title: 'Star' },
  newJob: { category: 'professional', title: 'New Job' },
  fresh: { category: 'passion', title: 'Fresh' },
  thesis: { category: 'academic', title: 'Thesis' },
};

test('groups run personal, client, academic', () => {
  assert.deepEqual(buildWall(registry).map(g => g.label), ['Personal projects', 'Client work', 'Academic']);
});

test('personal projects lead with the FEATURED ranking, then newest first', () => {
  const [personal] = buildWall(registry, ['star']);
  assert.deepEqual(personal.entries.map(e => e.key), ['star', 'fresh', 'toy']);
});

test('client work runs newest first', () => {
  const client = buildWall(registry).find(g => g.id === 'client');
  assert.deepEqual(client.entries.map(e => e.key), ['newJob', 'oldJob']);
});

test('academic hoists the thesis to the front even when it is not newest', () => {
  const academic = buildWall({ ...registry, later: { category: 'academic', title: 'Later' } })
    .find(g => g.id === 'academic');
  assert.equal(academic.entries[0].key, 'thesis');
});

test('only the first tiles of the first group print large', () => {
  const groups = buildWall(registry, ['star']);
  assert.deepEqual(groups[0].entries.map(e => e.large), [true, true, false].slice(0, groups[0].entries.length));
  assert.ok(groups.slice(1).every(g => g.entries.every(e => !e.large)));
  assert.equal(LARGE_COUNT, 2);
});

test('empty groups are left out', () => {
  assert.deepEqual(buildWall({ a: { category: 'passion', title: 'A' } }).map(g => g.id), ['personal']);
});

test('the live wall carries every registry entry exactly once', () => {
  const keys = buildWall(projects, FEATURED).flatMap(g => g.entries.map(e => e.key));
  assert.equal(keys.length, Object.keys(projects).length);
  assert.equal(new Set(keys).size, keys.length);
  const categories = new Set(Object.values(projects).map(p => p.category));
  for (const c of categories) assert.ok(GROUPS.some(g => g.category === c), `category "${c}" has a group`);
});

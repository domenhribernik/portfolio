import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FEATURED,
  featuredEntries,
  homepageEntries,
  HOMEPAGE_COUNT,
  archiveCount,
} from '../components/projects-index/logic.js';
import { projects } from '../components/project-data.js';

/* The homepage index carries a hand-ranked selection of passion projects.
   The ranking lives in FEATURED as registry keys; this suite runs it
   against the real registry so a renamed or deleted entry fails loudly. */

test('every FEATURED key exists in the live registry, in the agreed order', () => {
  assert.deepEqual(FEATURED, [
    'battleship',
    'seam',
    'nebo',
    'tarok',
    'workout',
    'recipes',
    'maze',
    'botaniq',
    'guitarBackingTracks',
  ]);
  for (const key of FEATURED) {
    assert.ok(projects[key], `FEATURED key "${key}" is missing from project-data.js`);
  }
});

test('featuredEntries returns registry entries in FEATURED order', () => {
  const titles = featuredEntries(projects).map(e => e.title);
  assert.equal(titles.length, FEATURED.length);
  assert.equal(titles[0], 'Battleship');
  assert.equal(titles.at(-1), 'Guitar Backing Tracks');
});

test('featuredEntries skips keys the registry no longer has', () => {
  const titles = featuredEntries({ nebo: { title: 'Nebo' } }).map(e => e.title);
  assert.deepEqual(titles, ['Nebo']);
});

test('homepageEntries prefers ranked entries with a screenshot, keeping rank order', () => {
  const registry = {
    battleship: { title: 'B', image: 'b.webp' },
    seam: { title: 'S' },
    nebo: { title: 'N', image: 'n.webp' },
    tarok: { title: 'T', image: 't.webp' },
  };
  assert.deepEqual(homepageEntries(registry, 2).map(e => e.key), ['battleship', 'nebo']);
});

test('homepageEntries tops up with unshot entries when too few have screenshots', () => {
  const registry = {
    battleship: { title: 'B' },
    seam: { title: 'S', image: 's.webp' },
    nebo: { title: 'N' },
  };
  assert.deepEqual(homepageEntries(registry, 2).map(e => e.key), ['battleship', 'seam']);
});

test('the live homepage prints six projects, all from FEATURED', () => {
  const picks = homepageEntries(projects);
  assert.equal(picks.length, HOMEPAGE_COUNT);
  for (const p of picks) assert.ok(FEATURED.includes(p.key));
});

test('archiveCount counts every registry entry for the all-projects link', () => {
  assert.equal(archiveCount({ a: {}, b: {}, c: {} }), 3);
  assert.ok(archiveCount(projects) >= 19);
});

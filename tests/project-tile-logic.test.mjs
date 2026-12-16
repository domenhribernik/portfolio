import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { firstSentence, destination, tileModel, plateSize, unifyPlates } from '../components/project-tile/logic.js';
import { projects } from '../components/project-data.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

test('firstSentence stops at the first real sentence end', () => {
  assert.equal(firstSentence('A scorekeeper for tarok. Handles radelci.'), 'A scorekeeper for tarok.');
  assert.equal(firstSentence('Never forget! Add plants.'), 'Never forget!');
});

test('firstSentence does not split on a period inside a sentence', () => {
  const share = 'Put share. in front of any address. Then scan it.';
  assert.equal(firstSentence(share), 'Put share. in front of any address.');
});

test('firstSentence returns a single sentence whole', () => {
  assert.equal(firstSentence('Just one line'), 'Just one line');
});

test('destination maps internal links to their public address', () => {
  assert.deepEqual(destination('views/workout'), { external: false, host: 'domenhribernik.com', last: 'workout' });
});

test('destination reads host and last path segment of external links', () => {
  assert.deepEqual(destination('https://www.vitamavric.com'), { external: true, host: 'vitamavric.com', last: '' });
  assert.equal(destination('https://github.com/me/fruit_algorithm').last, 'fruit_algorithm');
  assert.equal(destination('#'), null);
});

test('tileModel resolves links and images against the page prefix', () => {
  const m = tileModel({ key: 'x', title: 'X', description: 'One. Two.', image: 'assets/img/projects/x.webp',
    links: { visitSite: 'views/x', code: 'https://github.com/me/x' } }, { site: '../../' });
  assert.equal(m.href, '../../views/x');
  assert.equal(m.image, '../../assets/img/projects/x.webp');
  assert.equal(m.blurb, 'One. Two.');
  assert.deepEqual(m.extras, [{ href: 'https://github.com/me/x', label: 'Source code', newTab: true }]);
  assert.equal(m.meta, '', 'an internal project prints no address');
});

test('tileModel prints the host of an external destination and never the badge', () => {
  assert.equal(tileModel({ title: 'C', image: 'c.webp', description: '', links: { visitSite: 'https://client.example' } }).meta, 'client.example');
  assert.equal(tileModel({ title: 'P', badge: 'Thesis', description: '', links: { readMore: 'views/thesis' } }).meta, '');
});

test('a link ending in a file puts the host on the plate, not the filename', () => {
  const p = tileModel({ title: 'O', description: '', links: { readMore: 'https://lib.example/papers/42.pdf' } }).plate;
  assert.equal(p.big, 'lib.example');
  assert.equal(p.small, '');
});

test('without a screenshot the plate prints the address the tile opens', () => {
  const w = tileModel({ title: 'W', description: '', links: { visitSite: 'views/workout' } }).plate;
  assert.equal(w.small, 'domenhribernik.com');
  assert.equal(w.big, '/workout');
  const c = tileModel({ title: 'C', description: '', links: { visitSite: 'https://client.example' } }).plate;
  assert.equal(c.small, '');
  assert.equal(c.big, 'client.example');
});

test('blurb "first" keeps only the opening sentence', () => {
  assert.equal(tileModel({ title: 'T', description: 'One. Two.', links: {} }, { blurb: 'first' }).blurb, 'One.');
});

test('every registry image exists on disk (tools/project-shots writes them)', () => {
  for (const [key, p] of Object.entries(projects)) {
    if (!p.image) continue;
    assert.ok(existsSync(join(ROOT, p.image)), `${key}: ${p.image} is missing`);
  }
});

test('a plate already showing the host drops the matching address line', () => {
  const plain = tileModel({ title: 'C', description: '', links: { visitSite: 'https://client.example' } });
  assert.equal(plain.meta, '');
  const shot = tileModel({ title: 'C', description: '', image: 'c.webp', links: { visitSite: 'https://client.example' } });
  assert.equal(shot.meta, 'client.example');
});

test('plate type shrinks only as far as the longest unbreakable run needs', () => {
  const short = tileModel({ title: 'A', description: '', links: { visitSite: 'https://ajsa.com' } }).plate;
  const long = tileModel({ title: 'G', description: '', links: { visitSite: 'https://gasperstrazisar.com' } }).plate;
  assert.equal(short.size, 15, 'short addresses get the full size');
  assert.ok(long.size < 15, 'a long word scales down');
  assert.ok(long.size * 0.56 * 'gasperstrazisar.'.length <= 94, 'and still fits the frame');
});

test('plates only break after a dot, so an underscore never ends a line', () => {
  assert.equal(plateSize('/fruit_algorithm'), plateSize('/fruitxalgorithm'));
});

test('plates in one group share the smallest size, screenshots untouched', () => {
  const models = unifyPlates([
    { image: null, plate: { size: 15 } },
    { image: null, plate: { size: 10 } },
    { image: 'x.webp', plate: { size: 15 } },
  ]);
  assert.deepEqual(models.map(m => m.plate.size), [10, 10, 15]);
});

/* The four December pages are printed on QR codes, so two things must hold:
   they open on time on their own day and not before, and nothing on the site
   leads to them. */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { opensAt, timeLeft, isSameDay } from '../components/december/logic.js';
import { star, setType, LETTERS, DIGITS } from '../components/december/motifs.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const DAYS = [22, 23, 24, 25];
const NOON = Date.parse('2026-12-22T12:00:00+01:00');

//? Noon, except the 25th: at ten there is still coffee and breakfast to be had.
test('each page opens on its own day, Slovenian time', () => {
    for (const day of DAYS) {
        const [, opens] = /data-opens="([^"]+)"/.exec(read(`views/december${day}/index.html`));
        assert.equal(new Date(opens).toISOString(), `2026-12-${day}T${day === 25 ? '09' : '11'}:00:00.000Z`);
    }
});

test('the pages are noindexed, untracked and linked from nowhere', () => {
    for (const day of DAYS) {
        const html = read(`views/december${day}/index.html`);
        assert.match(html, /name="robots" content="noindex, nofollow"/);
        assert.doesNotMatch(html, /google-analytics|tawk|consent/);
    }
    //? robots.txt too: a Disallow line there would announce the address.
    for (const file of ['sitemap.xml', 'robots.txt', 'index.html', 'components/project-data.js',
        'views/projects/index.html', 'views/dashboard/index.html', 'tools/seo/config.js']) {
        assert.doesNotMatch(read(file), /december2\d/, `${file} mentions a December page`);
    }
});

test('the gift on the 24th has its film, light enough for a phone', () => {
    const html = read('views/december24/index.html');
    for (const attr of ['src', 'poster']) {
        const [, path] = new RegExp(`${attr}="../../(assets/iliana/[^"]+)"`).exec(html);
        const file = new URL(`../${path}`, import.meta.url);
        assert.ok(existsSync(file), path);
        assert.ok(statSync(file).size < 12e6, `${path} is too heavy`);
    }
    assert.doesNotMatch(html, /Activity (one|two|three|four|five|six)/);
});

test('unlock parameter: absent waits, bare opens, a number counts down', () => {
    const now = NOON - 5e6;
    assert.equal(opensAt('', NOON, now), NOON);
    assert.equal(opensAt('?fbclid=x', NOON, now), NOON);
    assert.equal(opensAt('?unlock', NOON, now), now);
    assert.equal(opensAt('?unlock=10', NOON, now), now + 10000);
    assert.equal(opensAt('?unlock=nonsense', NOON, now), now);
});

test('the biggest unit left leads, and one of anything is singular', () => {
    const at = (seconds) => timeLeft(NOON, NOON - seconds * 1000);
    assert.deepEqual(at(3 * 86400 + 3600 + 5).lead, { value: 3, word: 'DAYS' });
    assert.deepEqual(at(86400).lead, { value: 1, word: 'DAY' });
    assert.deepEqual(at(86399).lead, { value: 23, word: 'HOURS' });
    assert.deepEqual(at(86399).rest.map((u) => u.digits), ['59', '59']);
    assert.deepEqual(at(3600).lead, { value: 1, word: 'HOUR' });
    assert.deepEqual(at(60).lead, { value: 1, word: 'MINUTE' });
    assert.deepEqual(at(59).rest, []);
    assert.deepEqual(at(1).lead, { value: 1, word: 'SECOND' });
    assert.deepEqual(at(0).lead, { value: 0, word: 'SECONDS' });
    assert.deepEqual(at(-50).lead, { value: 0, word: 'SECONDS' });
});

test('midnight on the day still waits, but knows it is today', () => {
    const iso = '2026-12-22T12:00:00+01:00';
    assert.equal(isSameDay(iso, Date.parse('2026-12-21T23:59:59+01:00')), false);
    assert.equal(isSameDay(iso, Date.parse('2026-12-22T00:00:00+01:00')), true);
    assert.ok(Date.parse('2026-12-22T00:00:00+01:00') < opensAt('', NOON, 0));
});

test('every word and digit the countdown sets has a stitch pattern', () => {
    const words = ['H', 'M', 'S', 'DEC'];
    for (const size of [1, 60, 3600, 86400]) {
        for (const n of [1, 2, 3, 5]) words.push(timeLeft(n * size * 1000, 0).lead.word);
    }
    for (const word of words) {
        const rows = setType(word, LETTERS);
        assert.equal(new Set(rows.map((r) => r.length)).size, 1, word);
    }
    assert.equal(setType('0123456789', DIGITS).length, 9);
    const s = star(8);
    assert.equal(s.length, 17);
    assert.deepEqual(s, [...s].reverse());
});

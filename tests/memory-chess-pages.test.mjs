/* The wiring of views/memory-chess: nine pages that link to each other and
   share one stylesheet, one script folder and one set of pieces.

   The rule worth guarding is that links name FOLDERS ("../blindfold/"), never
   files. Production redirects /x/y.html to /x/y, which has no rewrite behind
   it and 404s, and nothing about that shows up on localhost. */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const VIEW = join(dirname(fileURLToPath(import.meta.url)), '..', 'views', 'memory-chess');
const PARTS = ['memory-board', 'legal-moves', 'move-piece', 'capture-piece',
    'partial-blindfold', 'blindfold-help', 'blindfold'];
const pages = ['', ...PARTS, 'progress'];
const read = (page) => readFileSync(join(VIEW, page, 'index.html'), 'utf8');
const refs = (html) => [...html.matchAll(/\s(?:href|src)="([^"]+)"/g)].map((m) => m[1])
    .filter((ref) => !/^https?:/.test(ref));

test('every local link, script and stylesheet resolves', () => {
    for (const page of pages) {
        for (const ref of refs(read(page))) {
            const target = resolve(VIEW, page, ref);
            assert.ok(existsSync(ref.endsWith('/') ? join(target, 'index.html') : target),
                `${page || 'home'}: ${ref}`);
        }
    }
});

test('nothing links to an .html file, which 404s on production', () => {
    for (const page of pages) {
        assert.deepEqual(refs(read(page)).filter((r) => r.includes('.html')), [], page || 'home');
    }
    for (const file of readdirSync(join(VIEW, 'js'))) {
        assert.doesNotMatch(readFileSync(join(VIEW, 'js', file), 'utf8'), /['"`][^'"`\s]*\.html['"`]/, file);
    }
});

test('the home page links every part, in order, then progress', () => {
    const home = read('');
    const lessons = [...home.matchAll(/<li><a href="([^"]+)"/g)].map((m) => m[1].replace('/', ''));
    assert.deepEqual(lessons, PARTS);
    assert.match(home, /href="progress\/"/);
});

test('each page has its own title, description and canonical', () => {
    const seen = { title: new Set(), description: new Set() };
    for (const page of pages) {
        const html = read(page);
        seen.title.add(/<title>([^<]+)</.exec(html)[1]);
        seen.description.add(/name="description" content="([^"]+)"/.exec(html)[1]);
        const path = page ? `memory-chess/${page}/` : 'memory-chess/';
        assert.ok(html.includes(`<link rel="canonical" href="https://domenhribernik.com/${path}">`), page);
    }
    assert.equal(seen.title.size, pages.length);
    assert.equal(seen.description.size, pages.length);
});

test('there is a drawing for every piece', () => {
    for (const piece of 'PNBRQK') {
        for (const side of 'wb') assert.ok(existsSync(join(VIEW, 'pieces', `${side}${piece}.svg`)));
    }
});

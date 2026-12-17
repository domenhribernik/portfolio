/* Where Google Analytics runs, and where it must not.

   Four rules, each one careless copy-paste from being undone:

     1. Only production counts. The loader injects the GA tag on
        domenhribernik.com and nowhere else, so a local XAMPP session or a
        preview host never lands in the statistics. The consent banner
        still behaves the same everywhere, so it can be tested locally.
     2. Every page a visitor can reach without signing in, starting with
        everything on the projects page, loads the loader.
     3. A chosen set of unlisted tools loads it too, because the owner
        wants to see how they are used (TRACKED_UNLISTED).
     4. The rest of the private tools never do (UNTRACKED).

   legal.test.mjs separately holds that the loader always sits behind
   consent.js. */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

import { projects } from '../components/project-data.js';
import { FLAGSHIP, EXTRA_PUBLIC_PAGES, NOT_DEPLOYED } from '../tools/seo/config.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');
const LOADER = /<script[^>]+components\/google-analytics\.js/;

/* Unlisted views that DO load analytics, by the owner's choice. A view
   whose whole folder is tracked ends in '/**': every page under it counts,
   so a new sub-page cannot quietly ship without the tag. */
const TRACKED_UNLISTED = [
    'iliana/**', 'dashboard', 'list', 'vrata', 'language',
    'pricing', 'wishlist',
];

/* Unlisted or personal views that must NOT load analytics. */
const UNTRACKED = ['account', 'admin', 'download', 'masaza', 'medication', 'seo'];

/* Every index.html at or under views/<dir>. */
function pagesUnder(dir) {
    const out = [];
    const walk = (rel) => {
        const full = join(ROOT, rel);
        if (!existsSync(full)) return;
        for (const e of readdirSync(full, { withFileTypes: true })) {
            if (e.isDirectory()) walk(`${rel}/${e.name}`);
            else if (e.name === 'index.html') out.push(`${rel}/index.html`);
        }
    };
    walk(`views/${dir}`);
    return out;
}

// ------------------------------------------------------------ host gate

/* Runs the real classic script against a stub page on the given host,
   with consent already granted, and reports whether the GA tag was
   injected and whether the analytics purpose was still declared. */
function runLoader(hostname) {
    const injected = [];
    let required = false;
    const window = {
        location: { hostname },
        portfolioConsent: {
            require: () => { required = true; },
            whenGranted: (_purpose, fn) => fn(),
        },
    };
    window.window = window;
    window.document = {
        createElement: () => ({}),
        head: { appendChild: (el) => injected.push(el.src) },
    };
    window.location = window.location;
    vm.runInNewContext(read('components/google-analytics.js'), window);
    return {
        tag: injected.some((src) => /googletagmanager\.com\/gtag\/js/.test(src)),
        required,
    };
}

test('the GA tag loads on the production domain', () => {
    for (const host of ['domenhribernik.com', 'www.domenhribernik.com']) {
        assert.equal(runLoader(host).tag, true, `expected the tag on ${host}`);
    }
});

test('the GA tag never loads off production, so dev visits never count', () => {
    for (const host of [
        'localhost', '127.0.0.1', '[::1]', '192.168.1.20', '',
        'domenhribernik.com.evil.example', 'notdomenhribernik.com',
    ]) {
        assert.equal(runLoader(host).tag, false, `the tag must not load on "${host}"`);
    }
});

test('the consent banner still asks for analytics locally, so it can be tested', () => {
    assert.equal(runLoader('localhost').required, true);
});

// --------------------------------------------------------- page coverage

function pageFor(view) {
    const file = `${view.replace(/\/$/, '')}/index.html`;
    assert.ok(existsSync(join(ROOT, file)), `${file} does not exist`);
    return file;
}

test('every page on the projects page loads analytics', () => {
    const views = new Set();
    for (const entry of Object.values(projects)) {
        for (const href of Object.values(entry.links ?? {})) {
            if (typeof href === 'string' && href.startsWith('views/')) views.add(href);
        }
    }
    assert.ok(views.size > 10, 'expected to find the registry\'s internal links');

    const missing = [...views].map(pageFor).filter((f) => !LOADER.test(read(f)));
    assert.deepEqual(missing, [], 'these project pages do not load components/google-analytics.js');
});

test('every other crawlable public page loads analytics', () => {
    const pages = ['index.html', ...[...FLAGSHIP, ...EXTRA_PUBLIC_PAGES].map(pageFor)];
    const missing = pages.filter((f) => !LOADER.test(read(f)));
    assert.deepEqual(missing, [], 'these public pages do not load components/google-analytics.js');
});

test('the chosen unlisted tools load analytics, every page under a tracked folder included', () => {
    const pages = TRACKED_UNLISTED.flatMap((v) =>
        v.endsWith('/**') ? pagesUnder(v.slice(0, -3)) : [pageFor(`views/${v}`)]);
    assert.ok(pages.length >= TRACKED_UNLISTED.length);

    const missing = pages.filter((f) => !LOADER.test(read(f)));
    assert.deepEqual(missing, [], 'these tracked pages do not load components/google-analytics.js');
});

test('the untracked private pages do not load analytics', () => {
    const offenders = UNTRACKED
        .flatMap(pagesUnder)
        .filter((f) => LOADER.test(read(f)));
    assert.deepEqual(offenders, [], 'these pages must not load components/google-analytics.js');
});

test('no view is both tracked and untracked, and no public page is untracked', () => {
    const tracked = TRACKED_UNLISTED.map((v) => v.replace(/\/\*\*$/, ''));
    assert.deepEqual(UNTRACKED.filter((v) => tracked.includes(v)), []);

    const publicViews = new Set([...FLAGSHIP, ...EXTRA_PUBLIC_PAGES]
        .map((v) => v.replace(/^views\//, '')));
    assert.deepEqual(UNTRACKED.filter((v) => publicViews.has(v)), []);
});

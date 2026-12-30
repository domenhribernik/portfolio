/* views/midva is a private page for two people. Anyone may read the rest of the
   site, so nothing public may name it or point at it. robots.txt counts too: a
   Disallow line there would announce it. */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const ROOT = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, ROOT), 'utf8');

/* Beseda and language hold Slovenian text, where "midva" is the word for "we two". */
const OWN_OR_SLOVENIAN = /^views\/(midva|beseda|language)\//;

test('no public page or shared script mentions midva', () => {
    const files = ['views', 'components'].flatMap((dir) => readdirSync(new URL(dir, ROOT), { recursive: true })
        .map((name) => `${dir}/${name}`.replaceAll('\\', '/')))
        .filter((name) => /\.(html|js|json|css)$/.test(name) && !OWN_OR_SLOVENIAN.test(name));
    assert.ok(files.length > 100, 'the search found too few files to mean anything');
    const naming = [...files, 'index.html', 'sitemap.xml', 'robots.txt'].filter((name) => /midva/i.test(read(name)));
    assert.deepEqual(naming, []);
});

test('the page itself asks search engines to stay away', () => {
    assert.match(read('views/midva/index.html'), /name="robots" content="noindex, nofollow"/);
});

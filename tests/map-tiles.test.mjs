import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';

// components/map-tiles.js is a classic script (views/ip's script.js is classic),
// so it is run in a vm context, as back-link.test.mjs does, and read through
// the global it sets.

const ROOT = new URL('..', import.meta.url).pathname;
const SOURCE = readFileSync(join(ROOT, 'components/map-tiles.js'), 'utf8');

// `key` stands in for what app/proxys/map-config.php prints (window.CARTO_KEY).
function load(key) {
    const window = key === undefined ? {} : { CARTO_KEY: key };
    vm.runInNewContext(SOURCE, { window });
    return window.cartoTiles;
}

test('the tile URL uses the CARTO rastertiles path for the requested style', () => {
    const { url } = load('k')('dark_all');
    assert.match(url, /^https:\/\/basemaps\.cartocdn\.com\/rastertiles\/dark_all\/\{z\}\/\{x\}\/\{y\}\{r\}\.png/);
});

test('with no key (no PHP, or CARTO_KEY unset) the URL carries no key parameter', () => {
    assert.doesNotMatch(load()('light_all').url, /key=/);
    assert.doesNotMatch(load('')('light_all').url, /key=/);
    assert.doesNotMatch(load(42)('light_all').url, /key=/);
});

test('the key from map-config.php is appended, URL-encoded', () => {
    assert.ok(load('ab c/1')('light_all').url.endsWith('.png?key=ab%20c%2F1'));
});

test('the key is read when the map is built, not when map-tiles.js loads', () => {
    const window = {};
    vm.runInNewContext(SOURCE, { window });
    window.CARTO_KEY = 'late';
    assert.ok(window.cartoTiles('light_all').url.endsWith('?key=late'));
});

test('the key is never written into the repo', () => {
    assert.doesNotMatch(SOURCE, /CARTO_KEY\s*=\s*['"][^'"]+['"]/);
});

test('attribution credits both OpenStreetMap and CARTO, as the terms require', () => {
    const { options } = load('k')('light_all');
    assert.match(options.attribution, /OpenStreetMap/);
    assert.match(options.attribution, /CARTO/);
});

// Drift guard: a page that builds its own CARTO URL skips the key and shows
// the "API KEY REQUIRED" watermark again.
test('no page hard-codes CARTO tiles outside components/map-tiles.js', () => {
    const offenders = [];
    const walk = (dir) => {
        for (const name of readdirSync(dir)) {
            const path = join(dir, name);
            if (statSync(path).isDirectory()) walk(path);
            else if (/\.(js|html)$/.test(name) && readFileSync(path, 'utf8').includes('basemaps.cartocdn.com')) {
                offenders.push(path.slice(ROOT.length));
            }
        }
    };
    walk(join(ROOT, 'views'));
    walk(join(ROOT, 'components'));
    assert.deepEqual(offenders.filter(p => p !== 'components/map-tiles.js'), []);
});

test('every page that uses cartoTiles loads the key, then components/map-tiles.js', () => {
    for (const [script, page] of [['views/ip/script.js', 'views/ip/index.html'], ['views/nebo/location-map.js', 'views/nebo/index.html']]) {
        assert.match(readFileSync(join(ROOT, script), 'utf8'), /cartoTiles\(/, script);
        const html = readFileSync(join(ROOT, page), 'utf8');
        const config = html.indexOf('<script src="../../app/proxys/map-config.php"></script>');
        const tiles = html.indexOf('<script src="../../components/map-tiles.js"></script>');
        assert.ok(config !== -1, `${page} loads map-config.php (the key)`);
        assert.ok(tiles > config, `${page} loads map-tiles.js after map-config.php`);
    }
});

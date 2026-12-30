// views/midva/character.js: every part can be drawn with every expression, an
// old recipe never breaks, and the page and the server agree on what exists.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ART, DEFAULT, EXPRESSIONS, PARTS, complete, pair, portrait } from '../views/midva/character.js';

/** Unbalanced tags, stray undefined and NaN are how a bad part shows up. */
function assertDrawable(svg, what) {
    assert.doesNotMatch(svg, /undefined|NaN|\[object/, what);
    const open = [];
    for (const [, close, name, self] of svg.matchAll(/<(\/?)([a-zA-Z]+)[^>]*?(\/?)>/g)) {
        if (close) assert.equal(open.pop(), name, `${what}: closes the wrong tag`);
        else if (!self) open.push(name);
    }
    assert.deepEqual(open, [], `${what}: leaves a tag open`);
}

test('parts.json, which the server checks against, lists exactly what can be drawn', () => {
    const file = JSON.parse(readFileSync(new URL('../views/midva/parts.json', import.meta.url), 'utf8'));
    const sorted = (kinds) => Object.fromEntries(Object.entries(kinds).map(([kind, fields]) =>
        [kind, Object.fromEntries(Object.entries(fields).map(([f, ids]) => [f, [...ids].sort()]).sort())]));
    assert.deepEqual(sorted(file), sorted(PARTS));
});

test('every part draws with every expression, and has a label', () => {
    for (const [field, options] of Object.entries(ART)) {
        for (const [id, part] of Object.entries(options)) {
            assert.ok(part.label, `${field}/${id} has no label`);
            for (const mood of EXPRESSIONS) {
                const worn = Array.isArray(DEFAULT[field]) ? [id] : id;
                assertDrawable(portrait({ ...DEFAULT, [field]: worn }, { mood }), `${field}/${id} ${mood}`);
            }
        }
    }
});

test('choosing a part always changes the picture', () => {
    const plain = (recipe) => portrait(recipe).replace(/\bm\d+-/g, 'm-').replace(/#m\d+-/g, '#m-');
    for (const [field, options] of Object.entries(ART)) {
        const seen = new Set(Object.keys(options).map((id) =>
            plain({ ...DEFAULT, extras: [], [field]: Array.isArray(DEFAULT[field]) ? [id] : id })));
        assert.equal(seen.size, Object.keys(options).length, `two ${field} options look the same`);
    }
});

test('the three expressions differ for every pair of eyes and mouth', () => {
    for (const eyes of Object.keys(ART.eyes)) {
        for (const mouth of Object.keys(ART.mouth)) {
            const faces = new Set(EXPRESSIONS.map((mood) => portrait({ ...DEFAULT, eyes, mouth }, { mood }).replace(/m\d+-/g, '')));
            assert.equal(faces.size, 3, `${eyes} with ${mouth}`);
        }
    }
});

test('a removed part falls back, and what still exists is kept', () => {
    const old = complete({ ...DEFAULT, hair: 'mohawk', beard: 'goatee', extras: ['tattoo', 'mole'], skin: 'tone-4' });
    assert.equal(old.hair, DEFAULT.hair);
    assert.equal(old.beard, null);
    assert.deepEqual(old.extras, ['mole']);
    assert.equal(old.skin, 'tone-4');
});

test('nothing at all still draws someone, and odd input is ignored', () => {
    for (const recipe of [null, undefined, {}, { hair: 'constructor', extras: 'mole', skin: 7, glasses: '"><script>' }]) {
        assert.deepEqual(complete(recipe), DEFAULT);
        assertDrawable(portrait(recipe), String(recipe));
    }
});

test('two pictures on one page never share a filter id', () => {
    const ids = [portrait(DEFAULT), portrait(DEFAULT), pair(DEFAULT, DEFAULT)].flatMap((svg) => [...svg.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]));
    assert.equal(new Set(ids).size, ids.length);
});

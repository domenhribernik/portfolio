// Unit tests for views/language/logic.js: the lesson validator, answer
// checking, the markup parsers and the routes.
// Run: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import {
    parseInline, paragraphs, plainText, parseCloze, parseChoiceText,
    normalizeAnswer, foldDiacritics, checkAnswer, seededShuffle,
    validateLesson, validateBlock, withDefaults, errorBlockKey, tocFromTheory,
    tally, parseRoute, routeHash, parseLessonJson, formatDay, languageName,
    LANGUAGES, languageFlag, courseName,
} from '../views/language/logic.js';

const manifest = JSON.parse(readFileSync(new URL('../views/language/components.json', import.meta.url)));
const lesson1 = JSON.parse(readFileSync(new URL('../views/language/examples/sl-biti.json', import.meta.url)));
const { cases } = JSON.parse(readFileSync(new URL('./fixtures/language-cases.json', import.meta.url)));

// --- The shared validation cases (the PHP validator runs the same file) ---

for (const c of cases) {
    test(`validator: ${c.name}`, () => {
        const paths = validateLesson(c.doc, manifest).map((e) => e.path).sort();
        assert.deepEqual(paths, c.expect);
    });
}

test('Lesson 1 is a valid lesson', () => {
    assert.deepEqual(validateLesson(lesson1, manifest), []);
});

test('every error carries a readable message', () => {
    const errors = validateLesson({ ...lesson1, level: 'Z9', bogus: 1 }, manifest);
    assert.ok(errors.length === 2);
    for (const e of errors) assert.ok(typeof e.message === 'string' && e.message.length > 5, e.message);
    assert.match(errors.find((e) => e.path === 'bogus').message, /Allowed: schema/);
});

test('an unknown block type lists the types that would fit', () => {
    const [e] = validateBlock({ type: 'quiz' }, manifest, 'exercise', 'test[0]');
    assert.equal(e.path, 'test[0].type');
    assert.match(e.message, /fill_blank/);
    assert.doesNotMatch(e.message, /heading/);
});

// --- Inline markup is a tree, never HTML ---

test('parseInline reads bold, italic and terms', () => {
    assert.deepEqual(parseInline('a **b** *c* `d`'), [
        { type: 'text', text: 'a ' },
        { type: 'strong', children: [{ type: 'text', text: 'b' }] },
        { type: 'text', text: ' ' },
        { type: 'em', children: [{ type: 'text', text: 'c' }] },
        { type: 'text', text: ' ' },
        { type: 'term', text: 'd' },
    ]);
});

test('parseInline nests a term inside bold', () => {
    assert.deepEqual(parseInline('**`nisem`**'), [{ type: 'strong', children: [{ type: 'term', text: 'nisem' }] }]);
});

test('parseInline keeps HTML and unclosed markers as literal text', () => {
    assert.deepEqual(parseInline('<b>x</b> *open'), [{ type: 'text', text: '<b>x</b> *open' }]);
});

test('paragraphs split on blank lines only', () => {
    assert.deepEqual(paragraphs('a\nb\n\n  \nc'), ['a\nb', 'c']);
    assert.equal(plainText('**Ne**, `nisem`.'), 'Ne, nisem.');
});

// --- Cloze and choice text ---

test('parseCloze finds blanks and alternatives', () => {
    const c = parseCloze('Knjiga je [tukaj|tu], [ni] tam.');
    assert.equal(c.error, null);
    assert.equal(c.blanks, 2);
    assert.deepEqual(c.segments, [
        { text: 'Knjiga je ' }, { answers: ['tukaj', 'tu'] }, { text: ', ' }, { answers: ['ni'] }, { text: ' tam.' },
    ]);
});

test('parseCloze reports broken brackets', () => {
    assert.match(parseCloze('a ] b').error, /no '\['/);
    assert.match(parseCloze('a [b').error, /never closed/);
    assert.match(parseCloze('a [b [c]]').error, /inside/);
});

test('parseChoiceText finds the starred option wherever it sits', () => {
    const c = parseChoiceText('Ona {sta|*je|so} doma.');
    assert.equal(c.error, null);
    assert.deepEqual(c.segments[1], { options: ['sta', 'je', 'so'], correct: 1 });
});

test('parseChoiceText needs exactly one star and two options', () => {
    assert.match(parseChoiceText('{*a}').error, /two options/);
    assert.match(parseChoiceText('{a|b}').error, /found 0/);
    assert.match(parseChoiceText('{*a|*b}').error, /found 2/);
});

// --- Checking answers ---

test('case, spacing and punctuation never decide an answer', () => {
    assert.equal(normalizeAnswer('  Ali   si DOMA? '), 'ali si doma');
    assert.equal(normalizeAnswer('Ne,nisem.'), 'ne nisem');
    assert.ok(checkAnswer('ali si doma', ['Ali si doma?']).ok);
});

test('a missing caron is accepted with a note, unless strict', () => {
    const loose = checkAnswer('Sem v sluzbi', ['Sem v službi.']);
    assert.equal(loose.ok, true);
    assert.equal(loose.note, 'Spelled Sem v službi.');
    assert.equal(checkAnswer('sluzbi', ['službi'], { strict: true }).ok, false);
    assert.equal(foldDiacritics('čšžćđ'), 'cszcd');
});

test('the exact spelling is preferred over the folded match', () => {
    const r = checkAnswer('sem', ['sem']);
    assert.equal(r.ok, true);
    assert.equal(r.note, null);
});

test('a wrong answer reports the first accepted answer', () => {
    assert.deepEqual(checkAnswer('smo', ['sem', 'jaz sem']), { ok: false, empty: false, expected: 'sem', note: null });
    assert.equal(checkAnswer('   ', ['sem']).empty, true);
});

test('NFD input from some keyboards still matches', () => {
    assert.ok(checkAnswer('šola', ['šola']).ok);
});

// --- Small helpers ---

test('seededShuffle is stable for a seed and keeps every item', () => {
    const a = seededShuffle(['a', 'b', 'c', 'd'], 'x');
    assert.deepEqual(a, seededShuffle(['a', 'b', 'c', 'd'], 'x'));
    assert.deepEqual([...a].sort(), ['a', 'b', 'c', 'd']);
});

test('withDefaults fills the heading level and the exercise prompt', () => {
    assert.equal(withDefaults({ type: 'heading', text: 'H' }, manifest).level, 2);
    assert.equal(withDefaults({ type: 'match', pairs: [] }, manifest).prompt, 'Match the pairs.');
    assert.equal(withDefaults({ type: 'match', prompt: 'Mine', pairs: [] }, manifest).prompt, 'Mine');
});

test('errorBlockKey pins an error to its block', () => {
    assert.equal(errorBlockKey('test[3].items[0].text'), 'test[3]');
    assert.equal(errorBlockKey('title'), null);
});

test('the table of contents lists level 2 headings by block index', () => {
    const toc = tocFromTheory(lesson1.theory);
    assert.equal(toc[0].id, 's-0');
    assert.ok(toc.length >= 5);
    assert.ok(toc.every((t) => /^s-\d+$/.test(t.id)));
});

test('tally adds up every graded answer', () => {
    assert.deepEqual(tally([[{ ok: true }, { ok: false }], [{ ok: true }]]), { correct: 2, total: 3 });
});

test('routes round-trip', () => {
    const routes = [
        { screen: 'languages' },
        { screen: 'authors', lang: 'sl', from: 'en' },
        { screen: 'lessons', lang: 'sl', from: 'en', author: 'domen.h' },
        { screen: 'lesson', lang: 'sl', from: 'en', author: 'domen.h', slug: 'biti' },
        { screen: 'mine', id: 12 },
        { screen: 'mine', id: null },
    ];
    for (const r of routes) assert.deepEqual(parseRoute(routeHash(r)), r);
    assert.deepEqual(parseRoute('#/mine/new'), { screen: 'mine', id: 'new' });
});

test('a course address names both languages, the learned one first', () => {
    assert.equal(routeHash({ screen: 'authors', lang: 'sl', from: 'en' }), '#/sl-from-en');
    assert.equal(routeHash({ screen: 'lesson', lang: 'sl', from: 'de', author: 'domen', slug: 'biti' }), '#/sl-from-de/domen/biti');
});

test('junk in the hash falls back to the nearest valid screen', () => {
    assert.deepEqual(parseRoute('#/SL-from-en'), { screen: 'languages' });
    assert.deepEqual(parseRoute('#/sl'), { screen: 'languages' }, 'a bare language is not a course');
    assert.deepEqual(parseRoute('#/sl-en'), { screen: 'languages' });
    assert.deepEqual(parseRoute('#/sl-from-en/<x>'), { screen: 'authors', lang: 'sl', from: 'en' });
    assert.deepEqual(parseRoute('#/sl-from-en/domen/Bad Slug'), { screen: 'lessons', lang: 'sl', from: 'en', author: 'domen' });
    assert.deepEqual(parseRoute('#/sl-from-en/%E0%A4'), { screen: 'authors', lang: 'sl', from: 'en' });
});

test('a course is named for the language learned and the one it is taught in', () => {
    assert.equal(courseName('sl', 'en'), 'Slovenian from English');
    assert.equal(courseName('sl', 'xx'), 'Slovenian from XX');
});

const FLAG_DIR = new URL('../views/language/flags/', import.meta.url);

test('every flag the language list names exists, and nothing else is shipped', () => {
    const files = readdirSync(FLAG_DIR).filter((f) => f.endsWith('.svg'));
    const named = Object.values(LANGUAGES).map((l) => l.flag).filter(Boolean);
    for (const f of named) assert.ok(files.includes(`${f}.svg`), `flags/${f}.svg is missing`);
    assert.deepEqual([...new Set(named)].sort(), files.map((f) => f.replace('.svg', '')).sort(), 'an unused flag file, or a missing one');
    assert.equal(languageFlag('sl'), 'flags/si.svg');
    assert.equal(languageFlag('en'), 'flags/gb.svg');
    assert.equal(languageFlag('xx'), null, 'an unknown language has no flag, the page shows its code');
});

test('flag files are plain artwork: no script, handler or outside reference', () => {
    for (const f of readdirSync(FLAG_DIR).filter((n) => n.endsWith('.svg'))) {
        const svg = readFileSync(new URL(f, FLAG_DIR), 'utf8');
        assert.doesNotMatch(svg, /<script|\son[a-z]+\s*=|<foreignObject|<image|@import|(?:href|url\()\s*["']?\s*(?:https?:|data:|javascript:)/i, f);
        assert.ok(svg.length < 12000, `${f} is ${svg.length} bytes; simplify it, it is drawn at 24px`);
    }
});

test('parseLessonJson reports where the JSON broke', () => {
    assert.equal(parseLessonJson('').error, 'Paste a lesson first.');
    assert.match(parseLessonJson('{\n"a": 1,\n}').error, /not valid JSON/);
    assert.deepEqual(parseLessonJson('{"a":1}').doc, { a: 1 });
});

test('dates are day first', () => {
    assert.equal(formatDay('2026-12-16 09:30:00'), '16.12.2026');
    assert.equal(formatDay(null), '');
    assert.equal(languageName('sl'), 'Slovenian');
    assert.equal(languageName('xx'), 'XX');
});

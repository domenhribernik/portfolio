// Holds views/language/components.json and views/language/blocks/ together.
// Adding a component is a manifest entry plus a blocks/<type>.js file; this
// suite fails when either half is missing, when an exercise cannot be graded,
// or when a component's own example would be rejected by the validator.
// Run: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { validateBlock, withDefaults } from '../views/language/logic.js';

const dir = new URL('../views/language/blocks/', import.meta.url);
const manifest = JSON.parse(readFileSync(new URL('../views/language/components.json', import.meta.url)));
const lesson1 = JSON.parse(readFileSync(new URL('../views/language/examples/sl-biti.json', import.meta.url)));

const files = readdirSync(dir).filter((f) => f.endsWith('.js') && !f.startsWith('_')).map((f) => f.slice(0, -3)).sort();
const types = Object.keys(manifest.blocks).sort();

test('every manifest type has a block file, and every block file a manifest entry', () => {
    assert.deepEqual(files, types);
});

for (const [type, def] of Object.entries(manifest.blocks)) {
    test(`${type}: manifest entry is complete`, () => {
        assert.ok(['theory', 'exercise'].includes(def.kind), 'kind');
        assert.ok(def.summary, 'summary');
        assert.ok(Array.isArray(def.rules) && def.rules.length > 0, 'rules for AI authors');
        assert.ok(def.example && def.example.type === type, 'example with its own type');
        if (def.kind === 'exercise') assert.ok(def.default_prompt, 'default_prompt');
        assert.ok(!JSON.stringify(def).includes('—'), 'no em dashes');
    });

    test(`${type}: its example passes the validator`, () => {
        assert.deepEqual(validateBlock(def.example, manifest, def.kind), []);
    });

    test(`${type}: exports what its kind needs`, async () => {
        const mod = await import(new URL(`${type}.js`, dir));
        if (def.kind === 'theory') {
            assert.equal(typeof mod.render, 'function', 'render');
        } else {
            for (const fn of ['mount', 'grade', 'count']) assert.equal(typeof mod[fn], 'function', fn);
            const example = withDefaults(def.example, manifest);
            const units = mod.grade(example, undefined);
            assert.equal(units.length, mod.count(example), 'one unit per counted answer');
            assert.ok(units.every((u) => u.ok === false && u.empty === true), 'an empty response is all wrong and all empty');
        }
    });
}

test('Lesson 1 uses every component', () => {
    const used = new Set([...lesson1.theory, ...lesson1.test].map((b) => b.type));
    assert.deepEqual([...used].sort(), types);
});

// --- Graders on Lesson 1 with real answers ---

const grader = async (type) => import(new URL(`${type}.js`, dir));
const block = (type) => lesson1.test.find((b) => b.type === type);

test('table_fill grades only the blank cells, in reading order', async () => {
    const { grade, count } = await grader('table_fill');
    const b = block('table_fill');
    assert.equal(count(b), 7);
    const response = b.rows.map((row) => row.map(() => []));
    response[1][1] = ['si'];
    response[2][1] = ['JE'];
    response[3][1] = ['sta'];
    const units = grade(b, response);
    assert.deepEqual(units.slice(0, 3).map((u) => u.ok), [true, true, false]);
    assert.equal(units[2].expected, 'sva');
});

test('fill_blank accepts a caron-less answer with a note', async () => {
    const { grade } = await grader('fill_blank');
    const units = grade({ items: [{ text: 'V [šoli] sem.' }] }, [['soli']]);
    assert.equal(units[0].ok, true);
    assert.match(units[0].note, /šoli/);
});

test('choice with two correct options needs both and nothing else', async () => {
    const { grade } = await grader('choice');
    const b = block('choice');
    const both = ['Nisem doma.', 'Jaz nisem doma.'];
    assert.equal(grade(b, [['vidva sta'], both])[1].ok, true);
    assert.equal(grade(b, [[], ['Nisem doma.']])[1].ok, false);
    assert.equal(grade(b, [[], [...both, 'Ni doma.']])[1].ok, false);
    assert.equal(grade(b, [['vi ste'], []])[0].explain, 'Two people take the dual: `vidva sta`.');
});

test('pick grades the starred option, not the first', async () => {
    const { grade, count } = await grader('pick');
    const b = { items: [{ text: 'Luka in Ana {so|*sta} doma.' }] };
    assert.equal(count(b), 1);
    assert.equal(grade(b, [['sta']])[0].ok, true);
    assert.equal(grade(b, [['so']])[0].expected, 'sta');
});

test('match grades by value, so a repeated right side works', async () => {
    const { grade } = await grader('match');
    const b = { pairs: [{ left: 'vidva', right: 'sta' }, { left: 'onadva', right: 'sta' }, { left: 'mi', right: 'smo' }] };
    assert.deepEqual(grade(b, ['sta', 'sta', 'sta']).map((u) => u.ok), [true, true, false]);
});

test('translate accepts any listed version, ignoring case and final punctuation', async () => {
    const { grade } = await grader('translate');
    const b = block('translate');
    const units = grade(b, ['v službi sem', 'si doma', 'Ona je utrujena']);
    assert.deepEqual(units.map((u) => u.ok), [true, true, false]);
});

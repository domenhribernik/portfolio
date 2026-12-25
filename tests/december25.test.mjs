/* Planning December 25: what can be picked when, and what has been missed.
   The hours themselves are read from the page, where they are meant to be
   edited. */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DAY_END, DAY_START, addToPlan, choiceState, firstFit, formatClock, minutesInto, nextFree, parseClock, restorePlan }
    from '../views/december25/logic.js';

const html = readFileSync(new URL('../views/december25/index.html', import.meta.url), 'utf8');
const [, OPENS] = /data-opens="([^"]+)"/.exec(html);
const activities = [...html.matchAll(/<li data-activity="(\w+)"([^>]*)>/g)].map(([, id, rest]) => {
    const get = (name) => new RegExp(`data-${name}="([^"]+)"`).exec(rest)?.[1];
    return { id, from: parseClock(get('from')), until: parseClock(get('until')), lasts: Number(get('lasts')), name: get('name') };
});
const by = (id) => activities.find((one) => one.id === id);
const at = (clock) => parseClock(clock);
const stateAt = (id, clock, plan = []) => choiceState(by(id), { at: at(clock), now: at(clock), plan }).state;

test('every activity on the page has usable hours and a scene', async () => {
    const { ICONS, SCENES } = await import('../views/december25/scenes.js');
    assert.equal(activities.length, 9);
    for (const one of activities) {
        assert.ok(one.name, one.id);
        assert.ok(one.from < one.until && one.until <= DAY_END, one.id);
        assert.ok(one.until >= DAY_START, `${one.id} is over before the page opens`);
        assert.ok(one.lasts > 0 && one.lasts % 5 === 0, one.id);
        assert.ok(ICONS[one.id] && SCENES[one.id], one.id);
    }
});

test('the planner starts the day when the page opens', () => {
    assert.equal(minutesInto(OPENS, Date.parse(OPENS)), DAY_START);
    assert.equal(formatClock(DAY_START), OPENS.slice(11, 16));
});

test('breakfast and coffee can be had at the opening and missed later', () => {
    for (const id of ['coffee', 'breakfast']) {
        assert.equal(stateAt(id, '10:00'), 'open');
        assert.equal(stateAt(id, '17:00'), 'missed');
    }
});

test('the lake is for the afternoon and the sauna for the night', () => {
    assert.equal(stateAt('lake', '14:30'), 'open');
    assert.equal(stateAt('lake', '18:00'), 'missed');
    assert.equal(stateAt('sauna', '14:30'), 'other');
    assert.equal(stateAt('sauna', '20:30'), 'open');
});

test('looking ahead does not make anything missed', () => {
    const state = choiceState(by('coffee'), { at: at('20:00'), now: at('12:10'), plan: [] });
    assert.deepEqual(state, { state: 'other', start: at('12:10') });
});

test('two things never overlap', () => {
    const film = { id: 'film', from: 0, until: 1440, lasts: 120 };
    const plan = [{ id: 'sauna', at: 1200, lasts: 90 }];
    assert.equal(choiceState(film, { at: 1140, now: 900, plan }).state, 'other');
    assert.equal(firstFit(film, 1140, plan), 1290);
    assert.equal(choiceState(film, { at: 1080, now: 900, plan }).state, 'open');
    assert.equal(nextFree(plan, 1230), 1290);
    assert.equal(nextFree(plan, 1100), 1100);
    const back = [{ id: 'a', at: 800, lasts: 60 }, { id: 'b', at: 860, lasts: 30 }];
    assert.equal(nextFree(back, 810), 890);
});

test('a plan that fills the hours says so, rather than calling it missed', () => {
    const lake = { id: 'lake', from: 780, until: 930, lasts: 120 };
    const plan = [{ id: 'x', at: 780, lasts: 240 }];
    assert.equal(choiceState(lake, { at: 1020, now: 780, plan }).state, 'full');
});

test('the clock is Slovenian, runs past midnight, and starts at the opening', () => {
    const clock = (iso) => minutesInto(OPENS, Date.parse(iso));
    assert.equal(clock('2026-12-25T13:37:00+01:00'), 13 * 60 + 35);
    assert.equal(clock('2026-12-25T20:00:00Z'), 21 * 60);
    assert.equal(clock('2026-12-26T00:20:00+01:00'), 24 * 60 + 20);
    assert.equal(clock('2026-12-25T00:30:00+01:00'), DAY_START);
    assert.equal(formatClock(24 * 60 + 5), '00:05');
    assert.equal(parseClock('24:30'), DAY_END);
    assert.equal(parseClock('nonsense'), null);
});

test('a saved plan survives, a broken one does not break the page', () => {
    const plan = addToPlan(addToPlan([], by('sauna'), at('20:00')), by('coffee'), at('12:15'));
    assert.deepEqual(plan.map((item) => item.id), ['coffee', 'sauna']);
    assert.deepEqual(restorePlan(JSON.stringify(plan), activities), plan);
    for (const bad of [null, '', '{', '{}', '[null]', '[{"id":"gone","at":800}]', '[{"id":"sauna"}]']) {
        assert.deepEqual(restorePlan(bad, activities), []);
    }
});

// views/midva/logic.js: which screen a person is on, what a tap does to a
// recipe, and that autosaving never puts an old face back.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    askedFor, choose, createSaver, createSender, editing, homeOf, isChosen, isIphone, noticeStep, phaseOf, sentLine, withName,
} from '../views/midva/logic.js';
import { DEFAULT, PARTS } from '../views/midva/character.js';

const state = (partner, revealed = false) => ({ me: { character: null }, partner, revealed });

test('each step of the first setup has its own screen', () => {
    assert.equal(phaseOf(state(null)), 'alone');
    assert.equal(phaseOf(state({ character: null, ready: false })), 'intro');
    assert.equal(phaseOf(state({ character: DEFAULT, ready: false })), 'building');
    assert.equal(phaseOf(state({ character: DEFAULT, ready: true })), 'waiting');
});

test('the reveal plays once, then it is home', () => {
    const revealed = state({ character: DEFAULT, ready: true }, true);
    assert.equal(phaseOf(revealed), 'reveal');
    assert.equal(phaseOf(revealed, true), 'home');
});

test('having met before does not skip a setup that is not finished', () => {
    assert.equal(phaseOf(state({ character: DEFAULT, ready: true }), true), 'waiting');
});

test('you draw your partner until the reveal, and yourself after', () => {
    assert.equal(editing({ revealed: false }), 'partner');
    assert.equal(editing({ revealed: true }), 'me');
});

test('tapping replaces a part, takes off an optional one, and toggles extras', () => {
    assert.equal(choose(DEFAULT, 'hair', 'bun', PARTS).hair, 'bun');
    assert.equal(choose(choose(DEFAULT, 'hair', 'bun', PARTS), 'hair', 'bun', PARTS).hair, 'bun');
    const glasses = choose(DEFAULT, 'glasses', 'round', PARTS);
    assert.equal(glasses.glasses, 'round');
    assert.equal(choose(glasses, 'glasses', 'round', PARTS).glasses, null);
    const two = choose(choose(DEFAULT, 'extras', 'mole', PARTS), 'extras', 'freckles', PARTS);
    assert.deepEqual(two.extras, ['mole', 'freckles']);
    assert.deepEqual(choose(two, 'extras', 'mole', PARTS).extras, ['freckles']);
    assert.deepEqual(DEFAULT.extras, [], 'the recipe passed in is never changed');
});

test('none is chosen when nothing is worn', () => {
    assert.ok(isChosen(DEFAULT, 'beard', null));
    assert.ok(!isChosen({ ...DEFAULT, beard: 'full' }, 'beard', null));
    assert.ok(isChosen({ ...DEFAULT, extras: ['mole'] }, 'extras', 'mole'));
});

/** A send that finishes only when told to. */
function slowSend() {
    const calls = [];
    const send = (job) => new Promise((resolve, reject) => calls.push({ job, resolve, reject }));
    return { calls, send };
}
const settle = () => new Promise((r) => setTimeout(r, 0));

test('quick taps become one save of the newest recipe', async () => {
    const sent = [];
    const saver = createSaver(async (job) => { sent.push(job); }, () => {}, 5);
    saver.push(1); saver.push(2); saver.push(3);
    await new Promise((r) => setTimeout(r, 30));
    assert.deepEqual(sent, [3]);
});

test('a tap during a save waits its turn, so the newest always lands last', async () => {
    const { calls, send } = slowSend();
    const saver = createSaver(send);
    saver.push('old');
    const finished = saver.flush();
    saver.push('mid'); saver.push('new');
    saver.flush();
    assert.equal(calls.length, 1, 'never two at once');
    calls[0].resolve();
    await settle();
    assert.deepEqual(calls.map((c) => c.job), ['old', 'new']);
    calls[1].resolve();
    await finished;
});

test('flushing with nothing to save does not block the next save', async () => {
    const sent = [];
    const saver = createSaver(async (job) => { sent.push(job); });
    await saver.flush();
    saver.push('a');
    await saver.flush();
    assert.deepEqual(sent, ['a']);
});

test('a failed save says so, and is sent again on retry', async () => {
    const seen = [];
    let fail = true;
    const sent = [];
    const saver = createSaver(async (job) => { if (fail) throw new Error('offline'); sent.push(job); }, (s) => seen.push(s));
    saver.push('a');
    await assert.rejects(saver.flush(), /offline/);
    assert.equal(seen.at(-1), 'failed');
    fail = false;
    await saver.flush();
    assert.deepEqual(sent, ['a']);
    assert.equal(seen.at(-1), 'saved');
});

test('something new waits to be opened, then stays with you', () => {
    assert.equal(homeOf({ received: null }), 'together');
    assert.equal(homeOf({ received: { opened: false } }), 'arriving');
    assert.equal(homeOf({ received: { opened: true } }), 'after');
});

test('a name goes into the words, and no name still reads well', () => {
    assert.equal(withName('{name} brought you something', 'Alex'), 'Alex brought you something');
    assert.equal(withName('{name} brought you something', null), 'Your partner brought you something');
    assert.equal(withName('Flowers from {name}', null), 'Flowers from your partner');
    assert.equal(withName('Flowers from {name}', '$& Co'), 'Flowers from $& Co');
});

test('the sender reads when it was sent, on their own clock', () => {
    const kinds = [{ id: 'flowers', sent: 'You sent flowers' }];
    const sentAt = new Date(2027, 0, 5, 23, 4).toISOString();
    assert.equal(sentLine({ type: 'flowers', sentAt }, kinds, new Date(2027, 0, 5, 23, 50)), 'You sent flowers at 23:04.');
    assert.equal(sentLine({ type: 'flowers', sentAt }, kinds, new Date(2027, 0, 6, 0, 10)), 'You sent flowers yesterday at 23:04.');
    assert.equal(sentLine(null, kinds), '');
    assert.equal(sentLine({ type: 'gone', sentAt }, kinds), '');
});

test('two quick taps send one moment', async () => {
    const { calls, send } = slowSend();
    let made = 0;
    const sender = createSender(send, () => `key${++made}`);
    const first = sender.send('flowers');
    const second = sender.send('flowers');
    assert.equal(calls.length, 1);
    calls[0].resolve('state');
    assert.deepEqual(await Promise.all([first, second]), ['state', 'state']);
    sender.send('flowers');
    assert.equal(calls[1].job.key, 'key2', 'a later send is a new moment');
});

test('trying again after a lost answer is the same moment, until the page has looked', async () => {
    const keys = [];
    let made = 0;
    const sender = createSender(async ({ key }) => { keys.push(key); throw new Error('offline'); }, () => ++made);
    await assert.rejects(sender.send('flowers'));
    await assert.rejects(sender.send('flowers'));
    sender.forget();
    await assert.rejects(sender.send('flowers'));
    assert.deepEqual(keys, [1, 1, 2]);
});

test('a key that cannot be made does not block the next try', async () => {
    let broken = true;
    const sender = createSender(async () => 'ok', () => { if (broken) throw new Error('no'); return 1; });
    await assert.rejects(sender.send('flowers'));
    broken = false;
    assert.equal(await sender.send('flowers'), 'ok');
});

test('an iPhone in a browser is shown the Home Screen, and nothing is offered where nothing works', () => {
    const ready = { iphone: true, installed: true, able: true, permission: 'default', subscribed: null, key: 'k' };
    assert.equal(noticeStep({ ...ready, installed: false }), 'install');
    assert.equal(noticeStep({ ...ready, installed: false, able: false, key: null }), 'install');
    assert.equal(noticeStep(ready), 'ask');
    assert.equal(noticeStep({ ...ready, able: false }), 'none');
    assert.equal(noticeStep({ ...ready, key: null }), 'none');
    assert.equal(noticeStep({ ...ready, permission: 'denied' }), 'blocked');
    assert.equal(noticeStep({ ...ready, iphone: false, installed: false }), 'ask');
});

test('someone who said yes is only offered it again once it has broken', () => {
    const yes = { iphone: false, installed: false, able: true, permission: 'granted', key: 'k' };
    assert.equal(noticeStep({ ...yes, subscribed: null }), 'on');
    assert.equal(noticeStep({ ...yes, subscribed: true }), 'on');
    assert.equal(noticeStep({ ...yes, subscribed: false }), 'ask');
});

test('iPhones and iPads are told apart from Macs', () => {
    assert.ok(isIphone({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X)', platform: 'iPhone', maxTouchPoints: 5 }));
    assert.ok(isIphone({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', platform: 'MacIntel', maxTouchPoints: 5 }));
    assert.ok(!isIphone({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', platform: 'MacIntel', maxTouchPoints: 0 }));
    assert.ok(!isIphone({ userAgent: 'Mozilla/5.0 (Linux; Android 16)', platform: 'Linux armv8l', maxTouchPoints: 5 }));
});

test('only a plain number in the address is a moment', () => {
    assert.equal(askedFor('?moment=42'), 42);
    for (const odd of ['', '?moment=', '?moment=0', '?moment=-1', '?moment=1e3', '?moment=4&moment', '?moment=x', '?moment=99999999999']) {
        assert.equal(askedFor(odd), odd === '?moment=4&moment' ? 4 : null, odd);
    }
});

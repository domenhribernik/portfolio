// The frame page's error card and its post-unlock countdown. The page runs in a
// car with no console, so what these produce is the only diagnosis anyone
// sees: a failure must never collapse into a bare "something went wrong".

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { explainFailure, textSnippet, SHOT_RE, countdown } from '../views/vrata/frame/logic.js';

test('a server failure shows its title, detail, hint and where it broke', () => {
    const card = explainFailure({
        status: 502,
        body: { error: 'capture_failed', stage: 'capture', reason: 'connection_refused',
                detail: 'The connection was refused.', hint: 'Try again.' },
    });
    assert.equal(card.title, 'Zajem slike ni uspel.');
    assert.equal(card.detail, 'The connection was refused.');
    assert.equal(card.hint, 'Try again.');
    assert.equal(card.code, 'capture_failed · connection_refused · capture · HTTP 502');
});

test('an unknown error code is shown raw, not swallowed', () => {
    const card = explainFailure({ status: 500, body: { error: 'something_new' } });
    assert.match(card.title, /something_new/);
});

test('a code that repeats as its own reason is printed once', () => {
    const card = explainFailure({ status: 502, body: { error: 'token_failed', reason: 'token_failed', stage: 'tuya' } });
    assert.equal(card.code, 'token_failed · tuya · HTTP 502');
});

test('a gateway page in front of PHP is blamed on the host, with its text', () => {
    const card = explainFailure({ status: 504, text: '<html><head><style>b{}</style></head><body><h1>504 Gateway Time-out</h1></body></html>' });
    assert.equal(card.detail, 'HTTP 504: 504 Gateway Time-out');
    assert.match(card.hint, /web server in front of PHP/);
});

test('a missing endpoint says the deploy has not landed', () => {
    assert.match(explainFailure({ status: 404, text: 'Not Found' }).hint, /not on the server/);
});

test('timeouts and network failures are told apart', () => {
    assert.equal(explainFailure({ timedOut: true, timeoutMs: 75000 }).code, 'client_timeout');
    assert.match(explainFailure({ timedOut: true, timeoutMs: 75000 }).detail, /75 s/);
    assert.equal(explainFailure({ offline: true }).code, 'network_error');
});

test('textSnippet strips markup and caps the length', () => {
    assert.equal(textSnippet('<p>a</p>\n\n<b>b</b>'), 'a b');
    assert.equal(textSnippet('x'.repeat(500)).length, 160);
});

test('only a fresh random shot name is accepted', () => {
    assert.ok(SHOT_RE.test('shots/shot-' + 'a'.repeat(32) + '.jpg'));
    assert.ok(!SHOT_RE.test('../../app/.env'));
    assert.ok(!SHOT_RE.test('shots/shot-latest.jpg'));
});

test('the countdown starts on its full count and has not fired', () => {
    assert.deepEqual(countdown(0, 3000), { secondsLeft: 3, done: false });
});

test('the count drops at each whole second, not before', () => {
    assert.equal(countdown(1, 3000).secondsLeft, 3);
    assert.equal(countdown(999, 3000).secondsLeft, 3);
    assert.equal(countdown(1000, 3000).secondsLeft, 2);
    assert.equal(countdown(2999, 3000).secondsLeft, 1);
});

test('it fires at the full wait and never counts below zero', () => {
    assert.deepEqual(countdown(2999, 3000), { secondsLeft: 1, done: false });
    assert.deepEqual(countdown(3000, 3000), { secondsLeft: 0, done: true });
    assert.deepEqual(countdown(7400, 3000), { secondsLeft: 0, done: true });
});

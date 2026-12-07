// The frame page's error card and diagnostics checklist. The page runs in a
// car with no console, so what these produce is the only diagnosis anyone
// sees: a failure must never collapse into a bare "something went wrong".

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { explainFailure, diagRows, textSnippet, SHOT_RE } from '../views/vrata/frame/logic.js';

test('a server failure shows its title, detail, hint and where it broke', () => {
    const card = explainFailure({
        status: 502,
        body: { error: 'capture_failed', stage: 'capture', reason: 'connection_refused',
                detail: 'The connection was refused.', hint: 'Run Diagnostika.' },
    });
    assert.equal(card.title, 'Zajem slike ni uspel.');
    assert.equal(card.detail, 'The connection was refused.');
    assert.equal(card.hint, 'Run Diagnostika.');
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

const healthy = {
    php: { exec: true, version: '8.2.1', disabled_process_functions: [] },
    bundled: { present: true, path: 'app/bin/ffmpeg', bytes: 145953296, perms: '0755', problem: null },
    ffmpeg: { bin: 'app/bin/ffmpeg', version: 'ffmpeg version n9.1', tls: true, rtsp: true },
    storage: { dir: 'views/vrata/frame/shots', writable: true },
    tuya: { ok: true },
    host: 'cam.example', port: 443,
    dns: { a: ['192.0.2.1'], aaaa: [] },
    tcp: { 443: { ok: true, ms: 40 } },
    capture: { stopped_at: null, ms: 4300, jpeg_bytes: 40960 },
};

test('a healthy report is all green', () => {
    const rows = diagRows(healthy);
    assert.deepEqual(rows.filter((r) => r.state !== 'ok'), []);
    assert.ok(rows.some((r) => r.note === '40 kB in 4300 ms'));
});

test('exec disabled names the disabled functions and skips running ffmpeg', () => {
    const rows = diagRows({
        ...healthy,
        php: { exec: false, disabled_process_functions: ['exec', 'proc_open'] },
        ffmpeg: { bin: null, problem: { detail: 'not allowed' } },
    });
    assert.equal(rows[0].state, 'fail');
    assert.match(rows[0].note, /exec, proc_open/);
    assert.equal(rows.find((r) => r.label === 'ffmpeg se zažene').state, 'skip');
});

test('a bad upload shows the server detail on its row', () => {
    const rows = diagRows({
        ...healthy,
        bundled: { present: true, path: 'app/bin/ffmpeg', problem: { detail: 'app/bin/ffmpeg is a zip archive' } },
        ffmpeg: { bin: null, problem: { detail: 'app/bin/ffmpeg is a zip archive' } },
    });
    assert.equal(rows[1].state, 'fail');
    assert.match(rows[1].note, /zip/);
});

test('no upload with no other ffmpeg fails; with another ffmpeg it is skipped', () => {
    const missing = diagRows({ ...healthy, bundled: { present: false, path: 'app/bin/ffmpeg' },
                               ffmpeg: { bin: null, problem: { detail: 'missing' } } });
    assert.equal(missing[1].state, 'fail');
    const other = diagRows({ ...healthy, bundled: { present: false, path: 'app/bin/ffmpeg' } });
    assert.equal(other[1].state, 'skip');
});

test('a build without TLS is flagged even though it runs', () => {
    const rows = diagRows({ ...healthy, ffmpeg: { ...healthy.ffmpeg, tls: false } });
    assert.equal(rows.find((r) => r.label === 'ffmpeg zna TLS in RTSP').note, 'no TLS');
});

test('a Tuya failure leaves out the network rows it never reached', () => {
    const { host, port, dns, tcp, capture, ...local } = healthy;
    const rows = diagRows({ ...local, tuya: { ok: false, detail: 'Tuya refused: code 1004' } });
    assert.equal(rows.find((r) => r.label === 'Tuya oblak').note, 'Tuya refused: code 1004');
    assert.ok(!rows.some((r) => r.label.startsWith('DNS')));
    assert.equal(rows.at(-1).state, 'skip');
});

test('a blocked port names the port', () => {
    const rows = diagRows({ ...healthy, tcp: { 443: { ok: false, error: 'Connection refused' } },
                            capture: { stopped_at: 'grab', detail: 'refused' } });
    const row = rows.find((r) => r.label.includes('443'));
    assert.equal(row.state, 'fail');
    assert.equal(row.note, 'Connection refused');
});

// views/midva/sw.js, the real file run against a stand-in for the browser: every
// push ends in something visible, and a tap opens our own page and no other.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import vm from 'node:vm';

const here = new URL('../views/midva/', import.meta.url);
const SCOPE = 'https://midva.test/views/midva/';

function worker(open = []) {
    const on = {};
    const did = { shown: [], opened: [] };
    const pages = open.map((url) => ({ url, got: [], focused: 0, focus() { this.focused += 1; return Promise.resolve(); }, postMessage(m) { this.got.push(m); } }));
    const self = {
        addEventListener: (type, run) => { on[type] = run; },
        registration: { scope: SCOPE, showNotification: async (title, options) => { did.shown.push({ title, ...options }); } },
        clients: { matchAll: async () => pages, openWindow: async (url) => { did.opened.push(url); } },
    };
    vm.runInNewContext(readFileSync(new URL('sw.js', here), 'utf8'), { self, URL });
    const fire = async (type, event) => {
        let wait;
        on[type]({ ...event, waitUntil: (p) => { wait = p; } });
        await wait;
    };
    return { did, pages, fire };
}
const message = { web_push: 8030, notification: { title: 'Alex brought you something', navigate: `${SCOPE}?moment=7`, tag: 'midva-moment' } };
const tapped = (url) => ({ notification: { data: { url }, close() {} } });
const plain = (value) => JSON.parse(JSON.stringify(value));

test('a push is shown, and an open page hears about it', async () => {
    const { did, pages, fire } = worker([SCOPE, 'https://midva.test/views/list/']);
    await fire('push', { data: { json: () => message } });
    assert.deepEqual(plain(did.shown), [{ title: 'Alex brought you something', tag: 'midva-moment', icon: 'icon-192.png', data: { url: `${SCOPE}?moment=7` } }]);
    assert.deepEqual(plain(pages.map((p) => p.got)), [[{ type: 'arrived' }], []]);
});

test('where the phone shows it by itself, it is not shown twice', async () => {
    const { did, fire } = worker();
    await fire('push', { notification: { title: 'x' }, data: { json: () => message } });
    assert.equal(did.shown.length, 0);
});

test('a push that makes no sense still shows something', async () => {
    for (const data of [null, { json: () => { throw new Error('not json'); } }, { json: () => ({}) }]) {
        const { did, fire } = worker();
        await fire('push', { data });
        assert.equal(did.shown.length, 1);
        assert.ok(did.shown[0].title);
    }
});

test('a tap opens that moment, or shows it in the page that is already open', async () => {
    const closed = worker(['https://midva.test/views/list/']);
    await closed.fire('notificationclick', tapped(`${SCOPE}?moment=7`));
    assert.deepEqual(closed.did.opened, [`${SCOPE}?moment=7`]);
    const open = worker([SCOPE]);
    await open.fire('notificationclick', tapped(`${SCOPE}?moment=7`));
    assert.deepEqual(open.did.opened, []);
    assert.equal(open.pages[0].focused, 1);
    assert.deepEqual(plain(open.pages[0].got), [{ type: 'open', id: 7 }]);
});

test('a tap never leaves our page, whatever the message said', async () => {
    for (const url of ['https://evil.example/?moment=7', 'https://evil.example/', 'javascript:alert(1)', undefined, `${SCOPE}?moment=7%26x`]) {
        const { did, fire } = worker();
        await fire('notificationclick', tapped(url));
        assert.equal(did.opened.length, 1);
        assert.match(did.opened[0], /^https:\/\/midva\.test\/views\/midva\/(\?moment=\d+)?$/);
    }
});

test('the manifest is what an iPhone needs to notify', () => {
    const manifest = JSON.parse(readFileSync(new URL('manifest.json', here), 'utf8'));
    assert.equal(manifest.display, 'standalone');
    for (const icon of manifest.icons) assert.ok(existsSync(new URL(icon.src, here)), icon.src);
    // Signing in happens at ../account/, and must not drop out of the app.
    const scope = new URL(manifest.scope, SCOPE).href;
    assert.ok('https://midva.test/views/account/'.startsWith(scope) && SCOPE.startsWith(scope));
});

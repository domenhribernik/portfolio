/* Screenshots of every project's own page, for the tiles on the homepage
   and views/projects. Zero dependencies: drives a local Chrome over the
   DevTools protocol (Node 22's global WebSocket) and encodes WebP with
   ffmpeg.

     node tools/project-shots/capture.mjs                    # every internal project
     node tools/project-shots/capture.mjs battleship nebo    # just these keys
     node tools/project-shots/capture.mjs --base https://domenhribernik.com

   --base is where the site is served (default: a static server on
   http://127.0.0.1:8765, e.g. `python3 -m http.server 8765` from the repo
   root). Static serving is enough for pages that render without PHP; a
   page that needs the backend renders an error state there, so capture it
   against XAMPP or production instead, and look at the result before
   committing it.

   Writes assets/img/projects/<key>.webp at 1280px wide (or the width in
   WIDTHS) and up to 2000px tall: the tile shows the top 16:10 and pans
   down the rest on hover. A page whose content is a narrow centred column
   (a form, a lobby) is shot at a narrower viewport so the UI fills the
   frame instead of floating in empty margin; keep those widths at 800 or
   more, or the pages switch to their phone layouts.
   A new file only shows on the site once its entry in
   components/project-data.js carries `image: "assets/img/projects/<key>.webp"`
   (tests/project-shots.test.mjs checks every such path exists).

   External links (client sites, PDFs, GitHub) are skipped in a run with
   no keys: those tiles print the destination instead of a screenshot.
   Name a key to shoot its live site anyway (the client work tiles):

     node tools/project-shots/capture.mjs vitaMavric ajsaPetSpa

   Look at an external shot before committing it: cwcyprus.com answers
   headless Chrome with a Cloudflare "verifying" page, which is why
   CWCyprus has no image. */

import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { projects } from '../../components/project-data.js';
import { primaryLink } from '../../components/project-links.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = join(ROOT, 'assets', 'img', 'projects');
const WIDTH = 1280;
const WIDTHS = { spyGame: 820 };
//? Shots staged by hand: a game played out between two seats, a song
//  mid-playback, a phone layout, a signed-in view, a page with re-timed
//  demo data, or the pages of a paper. A plain load would replace them with
//  a lobby or an empty state, so a run with no keys skips them; name one to
//  overwrite it anyway.
const STAGED = new Set([
    'battleship', 'seam', 'tarok', 'maze', 'guitarBackingTracks', 'workout',
    'botaniq', 'sourdough', 'share', 'ipLocator', 'OCRAlgorithm', 'FruitAlgorithm',
    'language', 'memoryChess',
]);
const VIEWPORT_H = 800;
const MAX_H = 2000;
const SETTLE_MS = 3500;

const args = process.argv.slice(2);
const baseAt = args.indexOf('--base');
const BASE = (baseAt >= 0 ? args.splice(baseAt, 2)[1] : 'http://127.0.0.1:8765').replace(/\/$/, '');
const only = new Set(args);

const sleep = ms => new Promise(r => setTimeout(r, ms));

const targets = Object.entries(projects)
    .filter(([key]) => (only.size === 0 && !STAGED.has(key)) || only.has(key))
    .map(([key, data]) => ({ key, href: primaryLink(data.links).href }))
    .map(t => ({ ...t, external: /^https?:/i.test(t.href) }))
    .filter(t => t.href !== '#' && !/^[a-z][a-z0-9+.-]*:/i.test(t.href)
        || (t.external && only.has(t.key) && !/\.pdf$/i.test(t.href)));

if (targets.length === 0) {
    console.error('Nothing to capture (unknown key, or only external links).');
    process.exit(1);
}

const profile = mkdtempSync(join(tmpdir(), 'project-shots-'));
const port = 9400 + Math.floor(Math.random() * 400);
const chrome = spawn('google-chrome', [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', '--mute-audio',
    `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
    `--window-size=${WIDTH},${VIEWPORT_H}`, 'about:blank',
], { stdio: 'ignore' });

let socket;
for (let i = 0; i < 50 && !socket; i++) {
    try {
        const pages = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
        socket = new WebSocket(pages.find(p => p.type === 'page').webSocketDebuggerUrl);
    } catch { await sleep(200); }
}
await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });

let seq = 0;
const waiting = new Map();
socket.onmessage = event => {
    const msg = JSON.parse(event.data);
    if (msg.id && waiting.has(msg.id)) { waiting.get(msg.id)(msg); waiting.delete(msg.id); }
};
const send = (method, params = {}) => new Promise(resolve => {
    const id = ++seq;
    waiting.set(id, resolve);
    socket.send(JSON.stringify({ id, method, params }));
});

await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: WIDTH, height: VIEWPORT_H, deviceScaleFactor: 1, mobile: false });
//? A stored "rejected" decision keeps the cookie banner out of every shot
//  without loading analytics or chat.
await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `try { localStorage.setItem('portfolio_consent', JSON.stringify({version:1,timestamp:new Date().toISOString(),analytics:false,chat:false})); } catch (e) {}`,
});
//? Entrance animations would freeze mid-flight; skip them.
await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });

for (const { key, href, external } of targets) {
    const width = WIDTHS[key] || WIDTH;
    await send('Emulation.setDeviceMetricsOverride', { width, height: VIEWPORT_H, deviceScaleFactor: 1, mobile: false });
    const url = external ? href : `${BASE}/${href.replace(/\/?$/, '/')}`;
    await send('Page.navigate', { url });
    await sleep(SETTLE_MS);
    const measured = await send('Runtime.evaluate', {
        expression: `document.querySelectorAll('.reveal').forEach(el => el.classList.add('is-in'));
                     Math.max(document.documentElement.scrollHeight, document.body.scrollHeight)`,
        returnByValue: true,
    });
    await sleep(400);
    const height = Math.min(MAX_H, Math.max(VIEWPORT_H, measured.result.result.value || VIEWPORT_H));
    const shot = await send('Page.captureScreenshot', {
        format: 'png', captureBeyondViewport: true,
        clip: { x: 0, y: 0, width, height, scale: 1 },
    });
    const png = join(profile, `${key}.png`);
    writeFileSync(png, Buffer.from(shot.result.data, 'base64'));
    const webp = join(OUT, `${key}.webp`);
    execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-i', png, '-c:v', 'libwebp', '-quality', '78', webp]);
    console.log(`${key.padEnd(22)} ${width}x${height}  ${url}`);
}

socket.close();
chrome.kill();
await sleep(300);
rmSync(profile, { recursive: true, force: true });

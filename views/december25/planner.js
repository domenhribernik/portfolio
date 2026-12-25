//? Planning December 25: drag the sun to a time, tap a patch, watch it happen,
//? and it is knitted into the scarf of the day. Decisions are in logic.js, the
//? knitting patterns in scenes.js, the hours and the words in index.html.

import { Grid, Knit, ROW_RATIO } from '../../components/december/knit.js';
import { DIGITS, noise } from '../../components/december/motifs.js';
import { Roll } from '../../components/december/roll.js';
import { DAY_END, DAY_START, STEP, addToPlan, choiceState, formatClock, minutesInto, nextFree, parseClock, restorePlan } from './logic.js';
import { Brush, CLIMAX, ICONS, SCENES, WAYS, mix } from './scenes.js';

const RED = '#b3131f';
const WINE = '#7f0c1b';
const CREAM = '#fff3dc';
const GREEN = '#11603f';
const PINE = '#0b4630';
const GOLD = '#f7b733';

const main = document.querySelector('main');
const day = main.querySelector('.day');
const scarf = day.querySelector('.scarf');
const bands = scarf.querySelector('.bands');
const question = day.querySelector('.question');
const sky = day.querySelector('.sky');
const slider = sky.querySelector('input');
const hint = day.querySelector('.hint');
const list = day.querySelector('.choices');
const announce = main.querySelector('.announce');
const moment = document.querySelector('.moment');
const calm = window.matchMedia('(prefers-reduced-motion: reduce)');

const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const smooth = (t) => t * t * t * (t * (t * 6 - 15) + 10);

const activities = [...list.children].map((li) => ({
    id: li.dataset.activity,
    name: li.dataset.name,
    from: parseClock(li.dataset.from),
    until: parseClock(li.dataset.until),
    lasts: Number(li.dataset.lasts),
    title: li.querySelector('h3').textContent,
    reward: li.querySelector('.reward').textContent,
    oops: li.querySelector('.oops').textContent,
    li,
}));
const find = (id) => activities.find((one) => one.id === id);

// ------------------------------------------------------------------- state

//? ?unlock&at=20:30 shows the page as it will be at 20:30. Neither is saved,
//? so trying things out leaves nothing behind for the real day.
const params = new URLSearchParams(location.search);
const preview = params.has('unlock') || params.has('at');
const pretend = parseClock(params.get('at'));
const loadedAt = Date.now();
const STORE = 'december25-plan';

function clockNow() {
    if (pretend === null) return minutesInto(main.dataset.opens, Date.now());
    return Math.max(DAY_START, Math.floor((pretend + (Date.now() - loadedAt) / 60000) / STEP) * STEP);
}

function load() {
    if (preview) return [];
    try { return restorePlan(localStorage.getItem(STORE), activities); } catch { return []; }
}
function save() {
    if (preview) return;
    try { localStorage.setItem(STORE, JSON.stringify(plan)); } catch { /* private mode: the plan lasts as long as the page */ }
}

let plan = load();
let now = clockNow();
let at = nextFree(plan, now);
let following = true;          // the sun moves with the clock until it is dragged
let dragged = false;
let tick = 0;
let busy = false;

// --------------------------------------------------------------- knitting

function knitOnto(canvas, width, cols, rows, most = Infinity) {
    const knit = new Knit(canvas, Math.min(width / cols, most));
    // An exact number of columns, or as many as fill the width if it is capped.
    knit.resize(rows, most === Infinity ? (cols - 0.5) * knit.cellWidth : width);
    if (most === Infinity) canvas.style.left = '0';
    return knit;
}

//? The same patch in yarn that has not been dyed yet.
function undyed(hex) {
    const n = parseInt(hex.slice(1), 16);
    const light = ((n >> 16) * 0.3 + ((n >> 8) & 255) * 0.59 + (n & 255) * 0.11) / 255;
    return mix('#7a1420', '#d98d85', Math.round(light * 6) / 6);
}

const PATCH = { cols: 23, rows: 25 };

function patchGrid(id, state) {
    const icon = ICONS[id];
    const dye = state === 'open' || state === 'picked' ? (c) => c : undyed;
    const grid = new Grid(PATCH.rows, PATCH.cols);
    const last = { r: PATCH.rows - 1, c: PATCH.cols - 1 };
    grid.band(0, PATCH.rows, (r, c) => {
        const rim = Math.min(r, c, last.r - r, last.c - c);
        return dye(rim === 0 ? ((r + c) % 2 ? CREAM : icon.ground) : icon.ground);
    });
    const ink = Object.fromEntries(Object.entries(icon.ink).map(([k, color]) => [k, dye(color)]));
    grid.stamp(icon.rows, 3, 3, ink);
    if (state === 'missed') {
        // Unravelled from the top right corner down.
        for (let r = 0; r < PATCH.rows; r++) {
            for (let c = 0; c < PATCH.cols; c++) {
                if (r < (c - 6) * 0.62 + noise(Math.floor(c / 2), 7) * 3 - 1) grid.set(r, c, null);
            }
        }
    }
    return grid;
}

const THREAD = `<svg class="patch-thread" viewBox="0 0 80 74" aria-hidden="true"><path d="M8 26c10-6 12 8 21 1s8-17 17-11-6 15 3 17 9-14 17-9-3 14 3 18 9 4 4 11-12 0-15 7 5 9 0 13" fill="none" stroke="#7a1420" stroke-width="5" stroke-linecap="round"/><path d="M8 26c10-6 12 8 21 1s8-17 17-11-6 15 3 17 9-14 17-9-3 14 3 18 9 4 4 11-12 0-15 7 5 9 0 13" fill="none" stroke="#d98d85" stroke-width="2.6" stroke-linecap="round"/></svg>`;

// --------------------------------------------------------------- patches

for (const one of activities) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'patch';
    button.innerHTML = '<span class="patch-knit"><canvas aria-hidden="true"></canvas></span><span class="patch-tag"><b></b><span></span></span>';
    button.querySelector('b').textContent = one.title;
    button.addEventListener('click', () => choose(one));
    one.li.append(button);
    one.button = button;
    one.note = button.querySelector('.patch-tag span');
    one.canvas = button.querySelector('canvas');
}

function noteFor(one, { state, start }) {
    if (state === 'picked') return `In our day at ${formatClock(start)}`;
    if (state === 'missed') return `Oops, you missed it. ${one.oops}`;
    if (state === 'full') return 'No room left for it today.';
    if (state === 'open') return one.lasts < 60 ? `${one.lasts} minutes` : `${String(one.lasts / 60).replace('.25', '¼').replace('.5', '½').replace('.75', '¾')} hour${one.lasts > 60 ? 's' : ''}`;
    return at < start ? `From ${formatClock(start)}` : now === start ? 'Only if we do it now' : `Only earlier, at ${formatClock(start)}`;
}

let patchWidth = 0;
function drawPatches(force = false) {
    const width = Math.min(list.firstElementChild.offsetWidth, 230);
    if (width !== patchWidth) { patchWidth = width; force = true; }
    for (const one of activities) {
        const status = choiceState(one, { at, now, plan });
        one.status = status;
        // Only what can start at the time under the sun can be tapped.
        one.button.disabled = !['open', 'picked'].includes(status.state);
        const note = noteFor(one, status);
        if (one.note.textContent !== note) one.note.textContent = note;
        if (one.button.dataset.state === status.state && !force) continue;
        one.button.dataset.state = status.state;
        const knit = knitOnto(one.canvas, width, PATCH.cols, PATCH.rows);
        knit.paint(patchGrid(one.id, status.state));
        one.button.querySelector('.patch-thread')?.remove();
        if (status.state === 'missed') one.button.querySelector('.patch-knit').insertAdjacentHTML('beforeend', THREAD);
    }
}

// ------------------------------------------------------------------- sky

const SKY_ROWS = 28;
const HILLS = 22;
const NOON = 12 * 60;
const SUNSET = 16 * 60 + 20;
const HOURS = [
    [600, '#79b9d6', '#ffe0bd', '#3a8f63'],
    [720, '#58b3cc', '#c4e8e4', '#2f8a5b'],
    [900, '#6cbad0', '#ffe9b8', '#2f8a5b'],
    [975, '#5c5a9c', '#ff9a5a', '#33664f'],
    [1050, '#1f2560', '#6a4583', '#173f3c'],
    [1200, '#10163c', '#232c6b', '#0e2c33'],
    [1500, '#0b0f2c', '#171d50', '#0b2028'],
];
const COLON = ['.', '.', '#', '#', '.', '#', '#', '.', '.'];

function skyColors(minutes) {
    const next = Math.max(1, HOURS.findIndex(([m]) => m >= minutes));
    const [from, ...a] = HOURS[next - 1], [to, ...b] = HOURS[next];
    const k = Math.round(((minutes - from) / (to - from)) * 12) / 12;
    return a.map((color, i) => mix(color, b[i], k));
}

let skyKnit, skyWidth = 0;
const track = () => ({ from: 6, to: skyKnit.cols - 7 });
const columnOf = (minutes) => {
    const { from, to } = track();
    return from + ((minutes - DAY_START) / (DAY_END - DAY_START)) * (to - from);
};

function drawSky() {
    const width = sky.clientWidth;
    if (!width) return;
    if (width !== skyWidth) {
        skyWidth = width;
        skyKnit = knitOnto(sky.querySelector('canvas'), width, 49, SKY_ROWS, 11);
    }
    const [top, low, hill] = skyColors(at);
    const night = at > SUNSET + 40;
    const grid = new Grid(SKY_ROWS, skyKnit.cols);
    const shades = [0, 1, 2, 3, 4].map((i) => mix(top, low, i / 4));
    grid.band(0, SKY_ROWS, (r, c) => {
        if (night && r < HILLS && noise(c, r * 5) > 0.965) return noise(c + r, Math.floor(tick / 6)) > 0.2 ? CREAM : low;
        return shades[Math.min(4, Math.floor((r / HILLS) * 4 + noise(r, c) * 0.9))];
    });

    // The sun goes down at twenty past four; the moon takes over.
    const c = Math.round(columnOf(at));
    const down = at <= SUNSET ? ((at - NOON) / (SUNSET - NOON)) ** 2 : 1 - Math.min(1, (at - SUNSET) / 100);
    const r = Math.round(16.5 + down * 6);
    const brush = new Brush(grid, r, c, tick);
    if (at <= SUNSET + 15) {
        for (let i = 0; i < 8; i++) {
            const a = (i / 8) * Math.PI * 2 + Math.floor(tick / 4) * 0.2;
            brush.dot((Math.sin(a) * 5.4) / ROW_RATIO, Math.cos(a) * 5.4, '#ffe28a');
        }
        brush.disc(0, 0, 3.6, down > 0.75 ? '#ff7f3f' : GOLD);
    } else {
        brush.disc(0, 0, 3.6, CREAM);
        brush.dot(-1, -1, '#d8cbb4'); brush.dot(2, 1, '#d8cbb4'); brush.dot(0, 2, '#d8cbb4');
    }

    for (let x = 0; x < grid.cols; x++) {
        const up = Math.round(HILLS + Math.sin(x * 0.21) * 1.2 + Math.sin(x * 0.07 + 2));
        for (let y = up; y < SKY_ROWS; y++) grid.set(y, x, hill);
    }
    // Houses with somebody home after dark.
    for (let x = 6; x < grid.cols - 4; x += 11) {
        const base = HILLS + 1 + (x % 2);
        grid.stamp(['..#..', '.###.', '#####', '.www.', '.wlw.'], base - 3, x - 2, { '#': '#f2f4fb', w: night ? '#4a2a24' : '#8f4d26', l: at > SUNSET - 20 && at < 1420 + noise(x) * 90 ? GOLD : '#3a1c18' });
    }

    // What is already planned, laid out along the day.
    grid.band(SKY_ROWS - 2, SKY_ROWS, WINE);
    for (const item of plan) {
        const end = Math.max(columnOf(item.at) + 1, columnOf(item.at + item.lasts) - 1);
        for (let x = Math.round(columnOf(item.at)); x <= end; x++) grid.band(SKY_ROWS - 2, SKY_ROWS, (y, col) => (col === x ? ICONS[item.id].ground : grid.get(y, col)));
    }
    if (!dragged && r < HILLS) {
        const nudge = Math.floor(tick / 4) % 2;
        for (const [y, x] of [[-2, 0], [-1, 1], [0, 2], [1, 1], [2, 0]]) {
            brush.dot(y, 7 + x + nudge, CREAM);
            if (at > now) brush.dot(y, -7 - x - nudge, CREAM);
        }
    }

    const text = formatClock(at);
    const ink = night ? CREAM : at > 930 ? CREAM : WINE;
    let left = Math.round((grid.cols - 25) / 2);
    for (const char of text) {
        const glyph = char === ':' ? COLON : DIGITS[char];
        grid.stamp(glyph, 2, left, ink);
        left += glyph[0].length + 1;
    }
    skyKnit.paint(grid);
}

function setTime(minutes, { byHand = false } = {}) {
    const wanted = Math.max(now, Math.min(DAY_END, Math.round(minutes / STEP) * STEP));
    at = Math.min(DAY_END, nextFree(plan, wanted));
    if (byHand) {
        dragged = true;
        following = at <= nextFree(plan, now);
        hint.hidden = true;
    }
    refresh();
}

let sliding = 0;
function slideTo(minutes) {
    cancelAnimationFrame(sliding);
    following = minutes <= nextFree(plan, now);
    if (calm.matches) { setTime(minutes); return Promise.resolve(); }
    const from = at;
    const long = 350 + Math.min(900, Math.abs(minutes - from) * 2.2);
    let start = 0;
    return new Promise((done) => {
        const step = (time) => {
            start ||= time;
            const k = Math.min(1, (time - start) / long);
            at = Math.round((from + (minutes - from) * smooth(k)) / STEP) * STEP;
            if (k === 1) at = minutes;
            refresh();
            if (k < 1) sliding = requestAnimationFrame(step); else done();
        };
        sliding = requestAnimationFrame(step);
    });
}

function timeUnder(event) {
    const box = sky.getBoundingClientRect();
    const c = (event.clientX - box.left - parseFloat(skyKnit.canvas.style.left)) / skyKnit.cellWidth;
    const { from, to } = track();
    return DAY_START + ((c - from) / (to - from)) * (DAY_END - DAY_START);
}
sky.addEventListener('pointerdown', (event) => {
    if (busy || event.button) return;
    cancelAnimationFrame(sliding);
    sky.setPointerCapture(event.pointerId);
    sky.classList.add('is-held');
    setTime(timeUnder(event), { byHand: true });
});
sky.addEventListener('pointermove', (event) => {
    if (sky.classList.contains('is-held')) setTime(timeUnder(event), { byHand: true });
});
for (const type of ['pointerup', 'pointercancel']) sky.addEventListener(type, () => sky.classList.remove('is-held'));

slider.min = DAY_START;
slider.max = DAY_END;
slider.step = STEP;
slider.addEventListener('input', () => {
    // Stepping back into something planned has to land before it, not after.
    const back = slider.value < at && plan.find((item) => slider.value >= item.at && slider.value < item.at + item.lasts);
    setTime(back ? back.at - STEP : Number(slider.value), { byHand: true });
});

// ----------------------------------------------------------------- scarf

const BAND = { cols: 57, rows: 23 };

function scarfCell() {
    return Math.min(day.clientWidth, 460) / BAND.cols;
}

function bandGrid(item) {
    const icon = ICONS[item.id];
    const light = [GOLD, CREAM, '#7cc6d6', '#a5d9dd', '#ff8f8a', '#f3a05a'].includes(icon.ground);
    const grid = new Grid(BAND.rows, BAND.cols);
    grid.band(0, BAND.rows, (r, c) => {
        if (r === 0 || r === BAND.rows - 1) return c % 2 ? CREAM : RED;
        if (c < 2 || c >= BAND.cols - 2) return (r + c) % 2 ? CREAM : RED;
        return icon.ground;
    });
    grid.stamp(icon.rows, 3, 4, icon.ink);
    let left = 26;
    for (const char of formatClock(item.at)) {
        const glyph = char === ':' ? COLON : DIGITS[char];
        grid.stamp(glyph, 2, left, light ? WINE : CREAM);
        left += glyph[0].length + 1;
    }
    return grid;
}

function drawScarf() {
    scarf.hidden = !plan.length;
    if (!plan.length) { bands.replaceChildren(); return; }
    const width = scarfCell() * BAND.cols;
    bands.replaceChildren(...plan.map((item) => {
        const one = find(item.id);
        const li = document.createElement('li');
        li.className = 'band';
        li.dataset.id = item.id;
        li.innerHTML = `<div class="band-cloth"><canvas aria-hidden="true"></canvas></div>
            <div class="band-tag"><span><time class="hidden-text"></time> <span class="band-name"></span></span>
            <button type="button"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 2l12 12M14 2L2 14" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg></button></div>`;
        li.querySelector('time').textContent = formatClock(item.at);
        li.querySelector('.band-name').textContent = one.name;
        const undo = li.querySelector('button');
        undo.setAttribute('aria-label', `Unpick ${one.name}`);
        undo.addEventListener('click', () => unpick(item.id));
        const canvas = li.querySelector('canvas');
        const knit = knitOnto(canvas, width, BAND.cols, BAND.rows);
        knit.paint(bandGrid(item));
        return li;
    }));
    for (const canvas of scarf.querySelectorAll('.fringe')) {
        const knit = knitOnto(canvas, width, BAND.cols, 4);
        const grid = new Grid(4, BAND.cols);
        grid.band(0, 4, (r, c) => (c % 3 === 2 ? null : c % 6 < 3 ? CREAM : GOLD));
        knit.paint(grid);
    }
}

const NEEDLES = `<svg class="needles" viewBox="0 0 400 60" aria-hidden="true"><g stroke-linecap="round"><path d="M12 46L330 22" stroke="#5c2412" stroke-width="9"/><path d="M12 45L330 21" stroke="#e3b67c" stroke-width="5.5"/><path d="M388 46L70 22" stroke="#5c2412" stroke-width="9"/><path d="M388 45L70 21" stroke="#e3b67c" stroke-width="5.5"/></g><circle cx="12" cy="46" r="10" fill="#f7b733"/><circle cx="388" cy="46" r="10" fill="#f7b733"/></svg>`;

//? The new band comes off the needles, row by row.
async function knitBand(id) {
    const li = bands.querySelector(`[data-id="${id}"]`);
    if (!li) return;
    li.scrollIntoView({ block: 'center', behavior: calm.matches ? 'auto' : 'smooth' });
    if (calm.matches) return;
    const cloth = li.querySelector('.band-cloth');
    const tag = li.querySelector('.band-tag');
    const tall = cloth.offsetHeight;
    tag.style.visibility = 'hidden';
    cloth.style.height = '0px';
    await wait(300);
    li.insertAdjacentHTML('beforeend', NEEDLES);
    const needles = li.querySelector('.needles');
    needles.animate([{ rotate: '-1.6deg' }, { rotate: '1.6deg' }], { duration: 130, direction: 'alternate', iterations: Infinity });
    const growing = cloth.animate([{ height: '0px' }, { height: `${tall}px` }], { duration: 1500, easing: `steps(${BAND.rows}, end)` });
    await growing.finished.catch(() => {});
    cloth.style.height = '';
    needles.remove();
    tag.style.visibility = '';
    tag.animate([{ transform: 'scale(1.35) rotate(-4deg)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 320, easing: 'cubic-bezier(0.2, 0.9, 0.3, 1)' });
}

async function unpick(id) {
    if (busy) return;
    busy = true;
    const li = bands.querySelector(`[data-id="${id}"]`);
    if (!calm.matches) {
        const cloth = li.querySelector('.band-cloth');
        li.querySelector('.band-tag').style.visibility = 'hidden';
        cloth.style.height = '0px';
        await cloth.animate([{ height: `${cloth.scrollHeight}px` }, { height: '0px' }], { duration: 550, easing: `steps(${BAND.rows}, end)` }).finished.catch(() => {});
    }
    const freed = plan.find((item) => item.id === id).at;
    plan = plan.filter((item) => item.id !== id);
    save();
    announce.textContent = `${find(id).name} unpicked.`;
    drawScarf();
    busy = false;
    // Straight to the hole it left: what instead?
    slideTo(nextFree(plan, Math.max(now, freed)));
    question.tabIndex = -1;
    question.focus({ preventScroll: true });
}

// --------------------------------------------------------------- choosing

async function choose(one) {
    if (busy) return;
    // The clock may have moved on since the patches were drawn, on a phone that
    // has only just woken up.
    now = clockNow();
    if (following || at < now) at = Math.min(DAY_END, nextFree(plan, now));
    refresh();
    const { state, start } = one.status;
    if (state !== 'open' && state !== 'picked') return;
    busy = true;
    cancelAnimationFrame(sliding);
    const fresh = state === 'open';
    // Saved before the show, so closing the page half way through loses nothing.
    if (fresh) { plan = addToPlan(plan, one, start); save(); }
    await playMoment(one, fresh, start);
    if (fresh) {
        const next = Math.min(DAY_END, nextFree(plan, start));
        drawScarf();
        await knitBand(one.id);
        busy = false;
        await slideTo(next);
    }
    busy = false;
    refresh();
}

// ----------------------------------------------------------------- moment

async function playMoment(one, fresh, start) {
    const sheet = moment.querySelector('.moment-sheet');
    const inner = moment.querySelector('.moment-inner');
    const canvas = inner.querySelector('canvas');
    const label = moment.querySelector('.moment-label');
    const button = label.querySelector('button');
    const way = Math.floor(Math.random() * WAYS.length);

    label.querySelector('h2').textContent = fresh ? `${one.name}, ${formatClock(start)}` : one.name;
    label.querySelector('p').textContent = one.reward.replace('{way}', WAYS[way]);
    button.textContent = fresh ? 'Knit it into our day' : 'Back to our day';

    const from = one.button.getBoundingClientRect();
    moment.classList.add('is-playing');
    moment.showModal();
    document.documentElement.style.overflow = 'hidden';

    let knit, row, frames = 0;
    const fit = () => {
        const width = moment.clientWidth, height = moment.clientHeight;
        knit = new Knit(canvas, Math.min(width / 49, height / 84 / ROW_RATIO));
        knit.resize(Math.ceil(height / knit.rowHeight), width);
        // The scene sits in what the label leaves free.
        const free = knit.rows - (label.offsetHeight + 24) / knit.rowHeight;
        row = Math.round(free / 2 + 3);
    };
    const draw = (t) => {
        const grid = new Grid(knit.rows, knit.cols);
        SCENES[one.id](new Brush(grid, row, (knit.cols - 1) / 2, frames), t, way);
        knit.paint(grid);
    };
    fit();

    let closed = false;
    const done = new Promise((resolve) => {
        const close = (event) => { event?.preventDefault(); closed = true; resolve(); };
        button.onclick = close;
        moment.oncancel = close;
    });

    const climax = CLIMAX[one.id];
    const began = performance.now();
    const seconds = () => (calm.matches ? climax + 0.9 : (performance.now() - began) / 1000);
    draw(seconds());
    window.addEventListener('resize', fit);
    const film = setInterval(() => {
        if (calm.matches) return;
        frames++;
        // Repainting single stitches leaves a faint trail behind anything that
        // moves, so start clean about once a second.
        if (frames % 14 === 0) knit.shown.fill(null);
        draw(seconds());
    }, 70);

    if (!calm.matches) {
        const x = from.left + from.width / 2, y = from.top + from.height / 3;
        const far = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
        sheet.animate([{ clipPath: `circle(40px at ${x}px ${y}px)` }, { clipPath: `circle(${far}px at ${x}px ${y}px)` }],
            { duration: 550, easing: 'cubic-bezier(0.5, 0, 0.2, 1)' });
        await Promise.race([wait(climax * 1000), done]);
    }
    if (!closed) {
        moment.classList.remove('is-playing');
        button.focus({ preventScroll: true });
        if (!calm.matches) {
            label.animate([
                { transform: 'translate(-50%, 130%) rotate(5deg)' },
                { transform: 'translate(-50%, -7%) rotate(-1.5deg)', offset: 0.7 },
                { transform: 'translate(-50%, 0)' },
            ], { duration: 560, easing: 'cubic-bezier(0.2, 0.8, 0.3, 1)' });
            if (fresh) burst(inner, knit, row);
        }
        await done;
    }

    clearInterval(film);
    window.removeEventListener('resize', fit);
    if (fresh) drawScarf();
    drawPatches();
    if (calm.matches) await wait(0); else await rollAway(sheet, inner, knit, ICONS[one.id].ground);
    moment.close();
    moment.classList.remove('is-playing');
    sheet.style.transform = inner.style.transform = '';
    inner.querySelectorAll('.loose-stitch').forEach((el) => el.remove());
    document.documentElement.style.overflow = '';
}

//? Loose stitches, thrown up from behind the label.
function burst(inner, knit, row) {
    const x = inner.offsetWidth / 2, y = row * knit.rowHeight;
    const reach = Math.min(inner.offsetWidth, 760);
    for (let i = 0; i < 46; i++) {
        const stitch = knit.sprite([GOLD, CREAM, '#ff8f8a', '#7cc6d6', RED][i % 5]);
        const piece = document.createElement('canvas');
        piece.width = stitch.width;
        piece.height = stitch.height;
        piece.getContext('2d').drawImage(stitch, 0, 0);
        piece.className = 'loose-stitch';
        piece.style.cssText = `left:${x}px;top:${y}px;width:${knit.cellWidth * 1.3}px`;
        inner.append(piece);
        const out = (Math.random() - 0.5) * reach;
        const up = 90 + Math.random() * 260;
        const spin = (Math.random() - 0.5) * 900;
        piece.animate([
            { transform: 'translate(0, 0)', opacity: 1, easing: 'cubic-bezier(0.1, 0.7, 0.5, 1)' },
            { transform: `translate(${out * 0.7}px, ${-up}px) rotate(${spin * 0.6}deg)`, opacity: 1, offset: 0.4, easing: 'cubic-bezier(0.5, 0, 0.9, 0.6)' },
            { transform: `translate(${out}px, ${200 - up * 0.3}px) rotate(${spin}deg)`, opacity: 0 },
        ], { duration: 1500 + Math.random() * 900, fill: 'forwards' }).finished.then(() => piece.remove(), () => {});
    }
}

//? The scene rolls up off the page, the way the countdown did.
function rollAway(sheet, inner, knit, lining) {
    const height = moment.clientHeight;
    const roll = new Roll(knit, [lining === RED ? GREEN : lining, CREAM], height);
    roll.canvas.style.left = knit.canvas.style.left;
    moment.append(roll.canvas);
    const from = height + roll.reach, to = -roll.reach;
    return new Promise((done) => {
        let start = 0;
        const frame = (time) => {
            start ||= time;
            const k = Math.min(1, (time - start) / 1300);
            const edge = from + (to - from) * smooth(k);
            sheet.style.transform = `translateY(${edge - height}px)`;
            inner.style.transform = `translateY(${height - edge}px)`;
            roll.draw(edge, height - edge);
            if (k < 1) { requestAnimationFrame(frame); return; }
            roll.canvas.remove();
            done();
        };
        requestAnimationFrame(frame);
    });
}

// ------------------------------------------------------------------- page

function refresh() {
    if (!day.offsetWidth) return;
    drawPatches();
    const left = activities.some((one) => ['open', 'other'].includes(one.status.state));
    sky.hidden = !left;
    list.hidden = now > DAY_END;
    hint.hidden = dragged || !left;
    hint.textContent = `Drag the ${at <= SUNSET + 15 ? 'sun' : 'moon'} to plan ahead.`;
    let text = following && at === now ? 'What are we doing now?' : `What are we doing at ${formatClock(at)}?`;
    if (!left) text = plan.length ? 'And that was our Christmas.' : 'Oops, we missed the whole day.';
    if (!left && plan.length && now <= DAY_END) text = 'That is our whole day.';
    if (question.textContent !== text) question.textContent = text;
    if (left) drawSky();
    slider.value = at;
    slider.setAttribute('aria-valuetext', formatClock(at));
}

let width = 0;
new ResizeObserver(() => {
    if (!day.offsetWidth || day.offsetWidth === width || busy) return;
    width = day.offsetWidth;
    now = clockNow();
    if (following) at = nextFree(plan, now);
    drawScarf();
    refresh();
}).observe(day);

setInterval(() => {
    if (!day.offsetWidth || document.hidden || busy) return;
    if (!calm.matches) tick++;
    const time = clockNow();
    if (time !== now) {
        now = time;
        if (following || at < now) at = Math.min(DAY_END, nextFree(plan, now));
        refresh();
    } else if (!calm.matches && !sky.hidden) {
        const box = sky.getBoundingClientRect();
        if (box.bottom > 0 && box.top < innerHeight) drawSky();
    }
}, 160);

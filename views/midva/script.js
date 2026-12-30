// views/midva: the DOM half. Decisions live in logic.js, drawing in character.js.
import { gatedFetch, loginUrl } from '../../components/auth-gate.js';
import { ART, DEFAULT, PARTS, complete, pair, portrait } from './character.js';
import {
    askedFor, choose, createSaver, createSender, editing, homeOf, isChosen, noticeStep, phaseOf, sameState, sentLine, withName,
} from './logic.js';
import { device, keepOn, onNotice, turnOn } from './notify.js';
import { play, still } from './scene.js';

const API = '../../app/controllers/midva-controller.php';
const POLL_MS = { alone: 5000, waiting: 5000, home: 10000 };
const MET_KEY = 'midva-met';
const NO_INSTALL_KEY = 'midva-install-later';
const ASKED_KEY = 'midva-notices-asked';

const $ = (id) => document.getElementById(id);
const app = $('app');

const HEAD = '16 -14 200 200';
// Each tab lists its groups: [recipe field, heading, crop for thumbnails]. No
// crop means the field is a colour and is shown as swatches.
const TABS = [
    ['Hair', [['hair', 'Style', HEAD], ['hairColor', 'Colour']]],
    ['Face', [['skin', 'Skin'], ['face', 'Shape', '50 70 140 104'], ['nose', 'Nose', '100 86 74 60']]],
    ['Eyes', [['eyes', 'Eyes', '84 72 96 60'], ['eyeColor', 'Colour'], ['brows', 'Eyebrows', '84 66 96 60']]],
    ['Mouth', [['mouth', 'Mouth', '96 110 80 56']]],
    ['Glasses', [['glasses', 'Glasses', HEAD]]],
    ['Beard', [['beard', 'Beard', HEAD]]],
    ['Extras', [['extras', 'Add as many as you like', '50 66 140 108']]],
    ['Jumper', [['topColor', 'Colour']]],
];

let state = null;
let recipe = null;
let tab = 0;
let building = false;
let playing = false;
let drawn = false; // whether what is on screen came from the state, not from an error
let poll = null;
let asked = askedFor(location.search); // the moment a tapped notification was about
let kept = false;

const partner = () => state?.partner?.name ?? 'your partner';
const capital = (s) => s[0].toUpperCase() + s.slice(1);

// ----- storage: only what this phone has already been shown -----
const seen = (key) => { try { return localStorage.getItem(key) === '1'; } catch { return false; } };
const setSeen = (key) => { try { localStorage.setItem(key, '1'); } catch { /* it is shown again, no harm */ } };
const met = () => seen(MET_KEY);
const forgetMet = () => { try { localStorage.removeItem(MET_KEY); } catch { /* nothing was kept */ } };

// ----- server -----
async function call(method, job, say, query = '') {
    let response;
    try {
        response = await fetch(API + query, {
            method,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(job),
        });
    } catch {
        throw Object.assign(new Error(say.offline), { ours: true });
    }
    const data = await response.json().catch(() => null);
    if (response.status === 401) throw Object.assign(new Error('You’ve been signed out. Reload to sign in again.'), { ours: true });
    if (!response.ok || !data) throw Object.assign(new Error(data?.error ?? say.failed), { ours: true, status: response.status });
    return data;
}

async function put(job) {
    try {
        state = await call('PUT', job, {
            offline: 'No connection. Your changes are still here, tap Done to try again.',
            failed: 'That did not save. Tap Done to try again.',
        });
    } catch (error) {
        if (error.status !== 409) throw error;
        // The partner pressed Done while this was open. Go and see.
        building = false;
        load();
    }
}

const sender = createSender((job) => call('POST', job, {
    offline: 'No connection, so nothing was sent. Try again in a moment.',
    failed: 'That didn’t go through. Try again.',
}), () => {
    // Not randomUUID: that only exists on https, and this is also tried out over Wi-Fi.
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
});

const opened = new Set();
/** Tells the server. If that fails the scene still plays, and the next poll tells it again. */
function markOpened(id) {
    opened.add(id);
    if (state.received?.id === id) state.received.opened = true;
    call('PATCH', { opened: id }, {}).catch(() => {});
}

const saver = createSaver(put, (status, error) => {
    $('status').textContent = status === 'failed' ? error.message : '';
});

function load() {
    // Asked for once the setup is behind them: before that there is nothing to open.
    return gatedFetch(API + (asked ? `?moment=${asked}` : ''), {}, {
        onSignedOut: () => wall({
            title: 'A little you, on their phone', text: 'Sign in to see your two.',
            scene: portrait(DEFAULT, { pose: 'wave' }), one: true, link: ['Sign in', loginUrl(location.pathname + location.search)],
        }),
        onForbidden: () => wall({
            title: 'This one is for two people', text: 'Your account isn’t part of a pair here.',
            scene: portrait(DEFAULT, { mood: 'surprised' }), one: true,
        }),
        onOk: ({ asked: wanted, ...data }) => {
            // Someone may have started drawing or watching while this was on its way.
            if (building || playing) return;
            sender.forget();
            if (wanted !== undefined && data.revealed && met()) {
                asked = null;
                history.replaceState(null, '', location.pathname);
                if (wanted) {
                    state = data;
                    drawn = true;
                    watch(wanted);
                    return;
                }
            }
            if (data.received && !data.received.opened && opened.has(data.received.id)) {
                state = data;
                markOpened(data.received.id);
                data = state;
            } else if (drawn && sameState(state, data)) {
                schedule();
                return;
            }
            state = data;
            show();
            if (!kept) {
                kept = true;
                keepOn(state.pushKey, saveSubscription);
            }
        },
        // A failed poll keeps what is on screen. Only a failed first load has nothing to show.
        onError: (text) => (state ? schedule() : wall({
            title: 'That didn’t load', text, scene: portrait(DEFAULT, { mood: 'surprised' }), one: true,
            buttons: [['Try again', load]],
        })),
    });
}

// ----- screens -----
function screen(name) {
    if (app.dataset.screen !== name) app.dataset.screen = name;
}

function fillButtons(into, className, list) {
    into.replaceChildren(...list.map(([label, run]) => {
        const node = document.createElement('button');
        node.type = 'button';
        node.className = className;
        node.textContent = label;
        node.onclick = run;
        return node;
    }));
    into.hidden = !list.length;
}

/** A message that is not about the couple's state, so the next load must redraw. */
function wall(options) {
    drawn = false;
    clearTimeout(poll);
    message(options);
}

function message({ title, text, scene, one = false, link, buttons = [], quiet = [] }) {
    building = false;
    $('status').textContent = '';
    $('title').textContent = title;
    $('text').textContent = text;
    // Only ever our own drawing: recipes hold ids, and complete() drops unknown ones.
    $('scene').innerHTML = scene;
    $('scene').classList.toggle('one', one);
    $('scene').classList.remove('noticed');
    $('link').hidden = !link;
    if (link) [$('link').textContent, $('link').href] = link;
    fillButtons($('buttons'), 'btn', buttons);
    fillButtons($('quiet'), 'btn-quiet', quiet);
    screen('message');
}

function schedule() {
    clearTimeout(poll);
    const wait = POLL_MS[phaseOf(state, met())];
    if (wait) poll = setTimeout(refresh, wait);
}

function show() {
    drawn = true;
    // Making each other again, perhaps with someone else: that reveal is a new one.
    if (!state.revealed) forgetMet();
    // Before anything is made, so the making happens in the app they will keep.
    if (step() === 'install' && !seen(NO_INSTALL_KEY)) {
        install();
        return;
    }
    const phase = phaseOf(state, met());
    const theirs = state.partner?.character;
    if (phase === 'alone') {
        message({
            title: 'Almost there', text: 'Your partner isn’t connected yet. Once they are, you can make each other.',
            scene: portrait(DEFAULT, { pose: 'wave' }), one: true,
        });
    } else if (phase === 'intro') {
        message({
            title: `You make ${partner()}. ${capital(state.partner.name ?? 'they')} ${state.partner.name ? 'makes' : 'make'} you.`,
            text: 'No peeking until you’re both done.',
            scene: portrait(DEFAULT, { pose: 'wave' }), one: true,
            buttons: [['Start', () => build(DEFAULT)]],
        });
    } else if (phase === 'building') {
        build(theirs);
    } else if (phase === 'waiting') {
        message({
            title: state.partner.name ? `Your ${partner()} is finished` : 'Your partner’s character is finished',
            text: 'You’ll both see each other as soon as you’re both done.',
            scene: portrait(theirs, { pose: 'wave' }), one: true,
            quiet: [['Change something', () => build(theirs)]],
        });
    } else if (phase === 'reveal') {
        reveal();
    } else {
        home();
    }
    schedule();
}

// ----- notifications -----
const step = () => noticeStep({ ...device(), key: state.pushKey });
const saveSubscription = (subscription) => call('POST', subscription, {
    offline: 'No connection, so they’re not on yet. Try again in a moment.',
    failed: 'That didn’t work. Try again in a moment.',
}, '?resource=push');

function install() {
    clearTimeout(poll);
    building = false;
    $('status').textContent = '';
    screen('install');
}
$('install-skip').onclick = () => {
    setSeen(NO_INSTALL_KEY);
    show();
    $('title').focus({ preventScroll: true });
};

function explain() {
    clearTimeout(poll);
    const name = state.partner.name;
    const later = () => { setSeen(ASKED_KEY); show(); };
    message({
        title: `Know when ${partner()} sends you something`,
        text: 'One notification for each thing they send, and nothing else.',
        scene: portrait(state.partner.character, { pose: 'wave' }), one: true,
        buttons: [['Turn on notifications', allow]],
        quiet: [['Not now', later]],
    });
    // Built from nodes, not markup: a name is whatever someone typed.
    const notice = document.createElement('div');
    const icon = Object.assign(document.createElement('img'), { src: 'icon-192.png', alt: '' });
    const words = document.createElement('div');
    words.append(
        Object.assign(document.createElement('b'), { textContent: withName(state.moments[0].notification, name) }),
        Object.assign(document.createElement('span'), { textContent: 'from Midva' }),
    );
    notice.className = 'notice';
    notice.append(icon, words);
    $('scene').classList.add('noticed');
    $('scene').prepend(notice);
}

async function allow() {
    const buttons = [...$('buttons').children, ...$('quiet').children];
    for (const node of buttons) node.disabled = true;
    $('status').textContent = '';
    try {
        const yes = await turnOn(state.pushKey, saveSubscription);
        setSeen(ASKED_KEY);
        show();
        if (yes) say('Notifications are on.');
    } catch (error) {
        for (const node of buttons) node.disabled = false;
        // The browser's own errors are written for developers.
        $('status').textContent = error.ours ? error.message : 'That didn’t work. Try again in a moment.';
    }
}

/** For someone who said no to the phone's own question: only the phone can undo that. */
function blocked() {
    clearTimeout(poll);
    message({
        title: 'Notifications are off',
        text: device().iphone
            ? 'To turn them on, open your iPhone’s Settings, then Notifications, then Midva.'
            : 'To turn them on, allow notifications for this page in your browser’s settings.',
        scene: portrait(state.partner.character, { mood: 'sleepy' }), one: true,
        buttons: [['Back', show]],
    });
}

function say(text) {
    $('status').textContent = text;
    setTimeout(() => { if ($('status').textContent === text) $('status').textContent = ''; }, 4000);
}

onNotice(({ type, id }) => {
    if (type === 'open' && id) asked = id;
    refresh();
});

// ----- moments -----
const lessMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const kindOf = (moment) => state.moments.find((kind) => kind.id === moment.type);
/** Who plays which part: on the phone of the one receiving, the partner is the sender. */
const receiving = () => ({ sender: state.partner.character, receiver: state.me.character });

function home() {
    const now = homeOf(state);
    const kind = state.received && kindOf(state.received);
    if (now === 'arriving') {
        message({
            title: withName(kind.notification, state.partner.name), text: '',
            scene: still(kind.scene, 'arriving', receiving(), kind.prop),
            buttons: [['Open', () => watch(state.received)]],
        });
        return;
    }
    // Once, the first time home is quiet. After that it is a link at the bottom.
    if (!kind && step() === 'ask' && !seen(ASKED_KEY)) {
        explain();
        return;
    }
    const offer = { install: ['Get notified', install], ask: ['Get notified', explain], blocked: ['Get notified', blocked] }[step()];
    message({
        title: kind ? withName(kind.after, state.partner.name) : 'The two of you',
        text: sentLine(state.sent, state.moments),
        scene: kind ? still(kind.scene, 'after', receiving(), kind.prop) : pair(state.me.character, state.partner.character),
        buttons: state.moments.map(({ id, label }) => [label, () => send(id)]),
        quiet: [...(kind ? [['See it again', () => watch(state.received)]] : []), ['Change how you look', () => build(state.me.character)], ...(offer ? [offer] : [])],
    });
}

function start(scene, people, holds, onEnd) {
    clearTimeout(poll);
    playing = true;
    play($('scene'), scene, people, holds, {
        reduced: lessMotion(),
        onEnd: () => { playing = false; onEnd(); },
    });
}

/** What is left after watching one that has ended, or that something newer has replaced. */
function remember(kind) {
    message({
        title: withName(kind.after, state.partner.name), text: '',
        scene: still(kind.scene, 'after', receiving(), kind.prop),
        buttons: [['Back', show]],
    });
}

/** The words are laid out first and held back, so nothing moves when the scene ends. */
function watch(moment) {
    const kind = kindOf(moment);
    const current = state.received?.id === moment.id;
    if (!moment.opened) markOpened(moment.id);
    if (current) home(); else remember(kind);
    app.classList.add('playing');
    for (const id of ['buttons', 'quiet']) $(id).inert = true;
    start(kind.scene, receiving(), kind.prop, () => {
        app.classList.remove('playing');
        for (const id of ['buttons', 'quiet']) $(id).inert = false;
        $('title').focus({ preventScroll: true });
        // One from before stays until they tap Back.
        if (current) schedule();
    });
}

async function send(type) {
    const buttons = [...$('buttons').children, ...$('quiet').children];
    for (const node of buttons) node.disabled = true;
    clearTimeout(poll);
    $('status').textContent = '';
    try {
        state = await sender.send(type);
    } catch (error) {
        for (const node of buttons) node.disabled = false;
        $('status').textContent = error.message;
        schedule();
        return;
    }
    const kind = state.moments.find((k) => k.id === type);
    message({ title: 'Sent', text: `On the way to ${partner()}.`, scene: '' });
    $('title').focus({ preventScroll: true });
    start(kind.sendScene, { sender: state.me.character }, kind.prop, () => {
        show();
        $('title').focus({ preventScroll: true });
    });
}

function refresh() {
    // Never pull the page out from under someone who is drawing.
    if (building || playing || document.hidden) return;
    load();
}

function reveal() {
    building = false;
    $('reveal-scene').innerHTML = pair(state.me.character, state.partner.character, { pose: 'wave' });
    $('after-text').textContent = `That’s you on the left, the way ${partner()} sees you.`;
    app.classList.remove('opened');
    $('after').inert = true;
    screen('reveal');
}

$('open').onclick = () => {
    app.classList.add('opened');
    $('after').inert = false;
    $('doors').inert = true;
    $('after-title').focus({ preventScroll: true });
    setSeen(MET_KEY);
};
// A notification may have been what brought them here.
$('keep').onclick = () => (asked ? load() : show());

// ----- builder -----
function build(from) {
    clearTimeout(poll);
    building = true;
    recipe = complete(from);
    tab = 0;
    $('builder-title').textContent = editing(state) === 'me' ? 'You' : capital(partner());
    $('status').textContent = '';
    drawTabs();
    drawChoices();
    drawPreview();
    screen('builder');
}

function drawPreview() {
    $('preview').innerHTML = portrait(recipe);
}

function drawTabs() {
    $('tabs').innerHTML = TABS.map(([label], i) =>
        `<button type="button" role="tab" id="tab-${i}" aria-controls="choices" aria-selected="${i === tab}" tabindex="${i === tab ? 0 : -1}">${label}</button>`).join('');
    $('choices').setAttribute('aria-labelledby', `tab-${tab}`);
}

function pickTab(i) {
    tab = (i + TABS.length) % TABS.length;
    for (const [n, button] of [...$('tabs').children].entries()) {
        button.setAttribute('aria-selected', n === tab);
        button.tabIndex = n === tab ? 0 : -1;
    }
    const button = $('tabs').children[tab];
    // Not scrollIntoView: that also scrolls the page itself on iOS.
    $('tabs').scrollTo({ left: button.offsetLeft - $('tabs').offsetLeft - 60, behavior: 'smooth' });
    $('choices').setAttribute('aria-labelledby', button.id);
    $('choices').scrollTop = 0;
    drawChoices();
}

const button = (field, id, inside, more = '') =>
    `<button type="button" data-field="${field}" data-id="${id ?? ''}" aria-pressed="${isChosen(recipe, field, id)}"${more}>${inside}</button>`;

/** A thumbnail is the character being made, wearing the part in question. */
function thumbnail(field, id, crop) {
    const wearing = PARTS.many[field] ? { ...recipe, [field]: [id] } : { ...recipe, [field]: id };
    return portrait(wearing, { only: 'head', crop });
}

function drawChoices() {
    $('choices').innerHTML = TABS[tab][1].map(([field, heading, crop]) => {
        const options = Object.entries(ART[field]);
        if (!crop) {
            return `<h2>${heading}</h2><div class="swatches">${options.map(([id, part]) =>
                button(field, id, '', ` style="--c:${part.base}" aria-label="${part.label}"`)).join('')}</div>`;
        }
        const none = PARTS.optional[field] ? button(field, null, `${thumbnail(field, null, crop)}None`) : '';
        return `<h2>${heading}</h2><div class="parts">${none}${options.map(([id, part]) =>
            button(field, id, thumbnail(field, id, crop) + part.label)).join('')}</div>`;
    }).join('');
}

$('tabs').onclick = (event) => {
    const hit = event.target.closest('button');
    if (hit) pickTab([...$('tabs').children].indexOf(hit));
};
$('tabs').onkeydown = (event) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    pickTab(tab + step);
    $('tabs').children[tab].focus();
};

$('choices').onclick = (event) => {
    const hit = event.target.closest('button');
    if (!hit) return;
    const { field, id } = hit.dataset;
    recipe = id ? choose(recipe, field, id, PARTS) : { ...recipe, [field]: null };
    drawPreview();
    drawChoices();
    // The button was redrawn, so put the keyboard back on it.
    $('choices').querySelector(`[data-field="${field}"][data-id="${id}"]`)?.focus({ preventScroll: true });
    saver.push({ for: editing(state), recipe });
};

$('done').onclick = async () => {
    $('done').disabled = true;
    try {
        saver.push({ for: editing(state), recipe, done: true });
        await saver.flush();
        // Not building any more means a save found out things moved on, and load() took over.
        if (!building) return;
        building = false;
        show();
    } catch { /* the saver has already said what went wrong */ } finally {
        $('done').disabled = false;
    }
};

document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
        // Closing the app right after a tap should not lose the tap.
        if (building) saver.flush().catch(() => {});
    } else if (state) {
        refresh();
    }
});

load();

// views/midva: the decisions, with no DOM. Tested by tests/midva-logic.test.mjs.

/**
 * Which screen a person is on, from what the server told them.
 * `met` is whether this browser has already played the reveal.
 */
export function phaseOf(state, met = false) {
    if (!state.partner) return 'alone';
    if (state.revealed) return met ? 'home' : 'reveal';
    if (state.partner.ready) return 'waiting';
    return state.partner.character ? 'building' : 'intro';
}

/**
 * What home shows. Something new waits to be opened first, and once opened it
 * stays with you until it ends or a newer one arrives.
 */
export function homeOf(state) {
    if (!state.received) return 'together';
    return state.received.opened ? 'after' : 'arriving';
}

/** Whether the page has anything new to draw. A poll that says the same thing changes nothing. */
export const sameState = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Where this device is with notifications. `none` means there is nothing to
 * offer, so nothing about them is shown: everything works without.
 */
export function noticeStep({ iphone, installed, able, permission, subscribed, key }) {
    // An iPhone in a browser cannot be notified at all until it is on the Home Screen.
    if (iphone && !installed) return 'install';
    if (!able || !key) return 'none';
    if (permission === 'denied') return 'blocked';
    // Someone who said yes is only offered it again once it is known to have broken.
    return permission === 'granted' && subscribed !== false ? 'on' : 'ask';
}

/** iPads say they are Macs, and no Mac has a touch screen. */
export const isIphone = ({ userAgent = '', platform = '', maxTouchPoints = 0 }) =>
    /iPhone|iPad|iPod/.test(userAgent) || (platform === 'MacIntel' && maxTouchPoints > 1);

/** The moment a notification was about, from the address it opened. */
export function askedFor(search) {
    const id = new URLSearchParams(search).get('moment') ?? '';
    return /^[1-9]\d{0,9}$/.test(id) ? Number(id) : null;
}

/** "Flowers from {name}", or "Flowers from your partner" for someone with no name set. */
export function withName(text, name) {
    const out = text.replace('{name}', () => name ?? 'your partner');
    return out[0].toUpperCase() + out.slice(1);
}

/** "You sent flowers at 14:05.", in this phone's own time zone. */
export function sentLine(sent, moments, now = new Date()) {
    const kind = moments.find((m) => m.id === sent?.type);
    if (!kind) return '';
    const at = new Date(sent.sentAt);
    const two = (n) => String(n).padStart(2, '0');
    const day = at.toDateString() === now.toDateString() ? '' : ' yesterday';
    return `${kind.sent}${day} at ${two(at.getHours())}:${two(at.getMinutes())}.`;
}

/**
 * Sends a moment once however often it is tapped. The key names the attempt, so
 * trying again after a lost answer is recognised as the same one by the server.
 * Once the page has seen for itself what was sent, forget() starts afresh.
 */
export function createSender(post, makeKey) {
    let keys = {};
    let running = null;
    async function attempt(type) {
        keys[type] ??= makeKey();
        const answer = await post({ type, key: keys[type] });
        delete keys[type];
        return answer;
    }
    return {
        send: (type) => (running ??= attempt(type).finally(() => { running = null; })),
        forget() { if (!running) keys = {}; },
    };
}

/** Whose character this person may change right now. The server enforces the same rule. */
export const editing = (state) => (state.revealed ? 'me' : 'partner');

/**
 * The recipe after tapping a part. A required part is replaced, an optional one
 * is taken off by tapping it again, and extras are switched on and off.
 */
export function choose(recipe, field, id, parts) {
    if (parts.many[field]) {
        const now = recipe[field] ?? [];
        return { ...recipe, [field]: now.includes(id) ? now.filter((x) => x !== id) : [...now, id] };
    }
    if (parts.optional[field]) {
        return { ...recipe, [field]: recipe[field] === id ? null : id };
    }
    return { ...recipe, [field]: id };
}

/** Whether a part is currently worn. An id of null means "none". */
export function isChosen(recipe, field, id) {
    const now = recipe[field] ?? null;
    return Array.isArray(now) ? now.includes(id) : now === id;
}

/**
 * Saves as you go, one request at a time. Taps that land while a save is in
 * flight collapse into one more save of the newest recipe, so two requests can
 * never arrive in the wrong order and put an old face back.
 */
export function createSaver(send, onStatus = () => {}, delay = 350) {
    let next = null;
    let timer = null;
    let running = null;

    async function drain() {
        try {
            while (next) {
                const job = next;
                next = null;
                onStatus('saving');
                try {
                    await send(job);
                } catch (error) {
                    // Keep the newest unsaved recipe, so a retry has something to send.
                    next ??= job;
                    onStatus('failed', error);
                    throw error;
                }
            }
            onStatus('saved');
        } finally {
            running = null;
        }
    }

    const flush = () => {
        clearTimeout(timer);
        // With nothing to send, drain() would finish before it could be stored
        // as running, and every later save would wait on it for ever.
        if (!running && !next) return Promise.resolve();
        running ??= drain();
        return running;
    };

    return {
        push(job) {
            next = job;
            clearTimeout(timer);
            timer = setTimeout(() => flush().catch(() => {}), delay);
        },
        flush,
    };
}

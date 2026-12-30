// views/midva: the short scenes a moment plays.
//
// A scene is a pure function of time that says where everyone is and what they
// are doing. The page plays it, the home screen shows one instant of it, and
// (later) the widget draws that same instant, so the three can never disagree.
//
// The stage is 440 wide. "sender" and "receiver" are roles: whose phone it is
// decides which character is on the left, and you are always on the left.
import { PROP_BOX, figure, grip, papers, portrait, prop, propPicture } from './character.js';

export const STAGE = { width: 440, height: 344, top: -14 };
const FIGURE = { width: 240, height: 334, feet: 304 };
const STEP = 0.23; // seconds per footstep

const clamp = (n) => Math.min(1, Math.max(0, n));
const smooth = (n) => n * n * (3 - 2 * n);
const mix = (a, b, n) => a + (b - a) * n;
/** 0 before from, 1 after to, and the way between. */
const during = (t, from, to) => clamp((t - from) / (to - from));

/** Paper puppets rock from foot to foot. */
function walking(t) {
    const step = Math.floor(t / STEP);
    const lift = Math.sin((t / STEP % 1) * Math.PI);
    return { legs: step % 2 ? 'stride' : 'passing', y: -6 * lift, tilt: (step % 2 ? 1 : -1) * 2.4 * lift };
}
const hop = (t, from, length, height) => -height * Math.sin(during(t, from, from + length) * Math.PI);
/** Towards each other and back, upright again before the gift is let go or taken. */
const lean = (t, from, length) => 4 * Math.sin(during(t, from, from + length) * Math.PI);

/** Where a held thing is on the stage, for the moment it changes hands. */
function gripOnStage(actor) {
    const { x, y, tilt, scale } = grip(actor.pose);
    return actor.flip
        ? { x: actor.x + FIGURE.width - x, y: actor.y + y, tilt: -tilt, scale }
        : { x: actor.x + x, y: actor.y + y, tilt, scale };
}

const FALLING = [
    ['petal-red', 4.95, 178, -26], ['petal-pink', 5.1, 196, 14], ['petal-gold', 5.25, 166, -8],
    ['petal-pink', 5.4, 150, -34], ['petal-red', 5.5, 188, 26],
];

function handover(t, holds) {
    const arrive = during(t, 0.5, 2.9);
    const moving = arrive > 0 && arrive < 1;
    const given = t >= 4.1;
    const taken = t >= 4.65;
    const sender = {
        role: 'sender', flip: true, mood: 'happy', pose: taken ? 'idle' : 'offering', holds: given ? null : holds,
        x: mix(490, 168, arrive) + 22 * smooth(during(t, 5.0, 5.5)), y: 0, tilt: -lean(t, 2.95, 1.1), legs: 'stand',
        ...(moving ? walking(t) : {}),
    };
    if (t >= 5.0 && t < 5.46) sender.legs = t < 5.23 ? 'passing' : 'stride';
    const receiver = {
        role: 'receiver', flip: false, holds: taken ? holds : null,
        mood: t >= 2.2 && !given ? 'surprised' : 'happy',
        pose: taken ? 'holding' : (t >= 3.35 ? 'reaching' : 'idle'),
        x: 0, y: hop(t, 2.2, 0.3, 9) + hop(t, 4.8, 0.36, 15) + hop(t, 5.2, 0.32, 9), tilt: lean(t, 3.4, 1.2), legs: 'stand',
    };
    const loose = [];
    if (given && !taken) {
        const way = smooth(during(t, 4.1, 4.65));
        const from = gripOnStage(sender);
        const to = gripOnStage({ ...receiver, pose: 'holding' });
        loose.push({
            key: 'gift', name: holds, x: mix(from.x, to.x, way), y: mix(from.y, to.y, way) - 16 * Math.sin(way * Math.PI),
            tilt: mix(from.tilt, to.tilt, way), scale: mix(from.scale, to.scale, way),
        });
    }
    if (holds === 'bouquet') {
        for (const [i, [name, start, x, drift]] of FALLING.entries()) {
            const n = during(t, start, start + 1.3);
            if (n > 0 && n < 1) {
                loose.push({ key: `petal-${i}`, name, x: x + drift * n + 7 * Math.sin(n * 9), y: 172 + 122 * n * (0.55 + 0.45 * n), tilt: drift * 9 * n, scale: 1 });
            }
        }
    }
    return { actors: [receiver, sender], loose };
}

function carryOff(t, holds) {
    const away = during(t, 0.9, 3.3);
    const moving = away > 0 && away < 1;
    return {
        actors: [{
            role: 'sender', flip: false, mood: 'happy', pose: 'offering', holds, tilt: 0, legs: 'stand',
            x: mix(100, 490, away), y: hop(t, 0.35, 0.32, 9), ...(moving ? walking(t) : {}),
        }],
        loose: [],
    };
}

/**
 * length is in seconds. The named instants are the ones shown as a still:
 * `arriving` before it is opened, `after` once it has been. `reduced` is the
 * instant shown instead of the animation when someone asks for less motion.
 */
export const SCENES = {
    handover: { frame: handover, length: 6.9, arriving: 2.05, after: 6.9, reduced: 6.9 },
    'carry-off': { frame: carryOff, length: 3.3, reduced: 0, rest: 2.2 },
};

export function frameAt(scene, t, holds) {
    return SCENES[scene].frame(Math.min(Math.max(t, 0), SCENES[scene].length), holds);
}

let count = 0;
const GROUND = '<ellipse cx="220" cy="304" rx="204" ry="17" fill="#2a211c" opacity=".12"/>';
const round = (n) => Math.round(n * 100) / 100;

/** One instant as a single <svg>. people is { sender, receiver }, two recipes. */
export function still(scene, moment, people, holds) {
    const id = `s${++count}`;
    const { actors, loose } = frameAt(scene, SCENES[scene][moment] ?? moment, holds);
    const drawn = actors.map((a) =>
        `<g transform="translate(${round(a.x)} ${round(a.y)}) rotate(${round(a.tilt)} 120 ${FIGURE.feet})${a.flip ? ' translate(240 0) scale(-1 1)' : ''}">${
            figure(people[a.role], { mood: a.mood, pose: a.pose, legs: a.legs, holds: a.holds, id })}</g>`).join('');
    return `<svg viewBox="0 ${STAGE.top} ${STAGE.width} ${STAGE.height}" aria-hidden="true">${papers(id)}${GROUND}${drawn}${
        loose.map((l) => prop(l.name, { x: round(l.x), y: round(l.y), tilt: round(l.tilt), scale: round(l.scale) }, id)).join('')}</svg>`;
}

// ------------------------------------------------------------------ playing

const look = (a) => [a.mood, a.pose, a.legs, a.holds ?? ''].join('|');

/**
 * Plays a scene inside an element. Every drawing it needs is made up front and
 * then only shown, hidden and moved, because redrawing paper shadows sixty
 * times a second is more than a phone should be asked to do.
 */
export function play(into, scene, people, holds, { reduced = false, onEnd = () => {} } = {}) {
    const { length, reduced: restAt, rest = 0 } = SCENES[scene];
    const stage = document.createElement('div');
    stage.className = 'stage';
    stage.innerHTML = `<svg viewBox="0 ${STAGE.top} ${STAGE.width} ${STAGE.height}" aria-hidden="true">${GROUND}</svg>`;

    const actors = new Map();
    const things = new Map();
    const add = (className, html) => {
        const node = document.createElement('div');
        node.className = className;
        node.innerHTML = html;
        stage.append(node);
        return node;
    };
    const times = reduced ? [restAt] : Array.from({ length: Math.ceil(length * 30) + 1 }, (_, i) => i / 30);
    for (const t of times) {
        const frame = frameAt(scene, t, holds);
        for (const a of frame.actors) {
            if (!actors.has(a.role)) actors.set(a.role, { node: add('actor', ''), looks: new Map() });
            const { node, looks } = actors.get(a.role);
            if (looks.has(look(a))) continue;
            node.insertAdjacentHTML('beforeend', portrait(people[a.role], { mood: a.mood, pose: a.pose, legs: a.legs, holds: a.holds, flip: a.flip }));
            looks.set(look(a), node.lastElementChild);
        }
    }
    for (const t of times) {
        for (const l of frameAt(scene, t, holds).loose) {
            if (!things.has(l.key)) things.set(l.key, add('thing', propPicture(l.name)));
        }
    }

    const draw = (t) => {
        const frame = frameAt(scene, t, holds);
        const unit = stage.clientWidth / STAGE.width;
        for (const a of frame.actors) {
            const { node, looks } = actors.get(a.role);
            node.style.transform = `translate3d(${a.x * unit}px, ${a.y * unit}px, 0) rotate(${a.tilt}deg)`;
            const wanted = looks.get(look(a));
            if (node.shown !== wanted) {
                node.shown?.classList.remove('on');
                wanted.classList.add('on');
                node.shown = wanted;
            }
        }
        const flying = new Map(frame.loose.map((l) => [l.key, l]));
        for (const [key, node] of things) {
            const l = flying.get(key);
            node.classList.toggle('on', !!l);
            if (l) {
                node.style.transform = `translate3d(${(l.x + PROP_BOX.x) * unit}px, ${(l.y + PROP_BOX.y - STAGE.top) * unit}px, 0) rotate(${l.tilt}deg) scale(${l.scale})`;
            }
        }
    };

    into.replaceChildren(stage);
    let now = reduced ? restAt : 0;
    let last = null;
    // The stage is sized in pixels, so turning the phone has to place it again.
    const resized = new ResizeObserver(() => { if (stage.isConnected) draw(now); else resized.disconnect(); });
    resized.observe(stage);
    draw(now);
    if (reduced) {
        setTimeout(onEnd, rest * 1000);
    } else {
        requestAnimationFrame(function tick(time) {
            // A phone that was locked half way carries on from where it was.
            now = Math.min(length, now + Math.min(0.05, last === null ? 0 : (time - last) / 1000));
            last = time;
            draw(now);
            if (now < length) requestAnimationFrame(tick);
            else onEnd();
        });
    }
}

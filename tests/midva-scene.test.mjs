// views/midva/scene.js: what a moment promises to show, checked on the numbers
// the page, the stills and the widget are all drawn from.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DEFAULT, EXPRESSIONS, POSE_IDS, PROP_IDS, grip } from '../views/midva/character.js';
import { SCENES, STAGE, frameAt, still } from '../views/midva/scene.js';

const MOMENTS = JSON.parse(readFileSync(new URL('../views/midva/moments.json', import.meta.url), 'utf8'));
const people = { sender: DEFAULT, receiver: { ...DEFAULT, hair: 'bun' } };
const role = (frame, name) => frame.actors.find((a) => a.role === name);
const everyFrame = (scene, holds) =>
    Array.from({ length: Math.ceil(SCENES[scene].length * 60) + 1 }, (_, i) => frameAt(scene, i / 60, holds));

test('every moment is defined completely, with art that exists', () => {
    assert.equal(new Set(MOMENTS.map((m) => m.id)).size, MOMENTS.length);
    for (const m of MOMENTS) {
        for (const field of ['id', 'label', 'notification', 'after', 'sent']) assert.ok(m[field], `${m.id} has no ${field}`);
        assert.match(m.id, /^[a-z-]{1,32}$/);
        assert.ok(Number.isInteger(m.expiresAfterHours) && m.expiresAfterHours > 0);
        assert.ok(PROP_IDS.includes(m.prop));
        const scene = SCENES[m.scene];
        assert.ok(scene && 'arriving' in scene && 'after' in scene, `${m.id} has nothing to show before or after`);
        assert.equal(role(frameAt(m.scene, scene.arriving, m.prop), 'sender').pose, m.senderPose);
        assert.equal(role(frameAt(m.scene, scene.after, m.prop), 'receiver').pose, m.receiverPoseAfter);
        assert.ok(SCENES[m.sendScene]);
    }
});

test('before it is opened the partner arrives with it, and after it is yours', () => {
    for (const m of MOMENTS) {
        const before = frameAt(m.scene, SCENES[m.scene].arriving, m.prop);
        assert.equal(role(before, 'sender').holds, m.prop);
        assert.equal(role(before, 'receiver').holds, null);
        const after = frameAt(m.scene, SCENES[m.scene].after, m.prop);
        assert.equal(role(after, 'receiver').holds, m.prop);
        assert.equal(role(after, 'sender').holds, null);
        assert.deepEqual(after.loose, [], 'nothing is left hanging in the air');
    }
});

test('there is exactly one bouquet at every instant, and it never jumps', () => {
    let last = null;
    for (const [i, frame] of everyFrame('handover', 'bouquet').entries()) {
        const held = frame.actors.filter((a) => a.holds);
        const flying = frame.loose.filter((l) => l.name === 'bouquet');
        assert.equal(held.length + flying.length, 1, `frame ${i}`);
        const at = held.length
            ? { x: held[0].x + (held[0].flip ? 240 - grip(held[0].pose).x : grip(held[0].pose).x), y: held[0].y + grip(held[0].pose).y }
            : flying[0];
        if (last) assert.ok(Math.hypot(at.x - last.x, at.y - last.y) < 9, `the bouquet jumps at frame ${i}`);
        last = at;
    }
});

test('walking in starts off the edge of the screen, and nobody walks through anybody', () => {
    // A phone shows about 31 units of ground either side of the stage.
    const first = role(frameAt('handover', 0, 'bouquet'), 'sender');
    assert.ok(first.x + 240 - grip('offering').x - 60 > STAGE.width + 31 - 60 + 24);
    for (const frame of everyFrame('handover', 'bouquet')) {
        assert.ok(role(frame, 'sender').x - role(frame, 'receiver').x >= 160);
    }
});

test('every frame uses poses and faces that can be drawn, with sound numbers', () => {
    for (const [scene, { reduced }] of Object.entries(SCENES)) {
        for (const frame of everyFrame(scene, 'bouquet')) {
            for (const a of frame.actors) {
                assert.ok(POSE_IDS.includes(a.pose) && EXPRESSIONS.includes(a.mood));
                assert.ok([a.x, a.y, a.tilt].every(Number.isFinite));
                assert.ok(!a.holds || grip(a.pose), `${a.pose} has no hand for it`);
            }
            for (const l of frame.loose) assert.ok(PROP_IDS.includes(l.name));
        }
        const { x } = role(frameAt(scene, reduced, 'bouquet'), 'sender');
        assert.ok(x >= 0 && x + 200 <= STAGE.width, `${scene} shows nobody when motion is reduced`);
    }
});

test('a still is one sound picture, whoever is in it', () => {
    for (const [scene, moments] of [['handover', ['arriving', 'after']], ['carry-off', ['reduced']]]) {
        for (const moment of moments) {
            for (const who of [people, { sender: null, receiver: undefined }]) {
                const svg = still(scene, moment, who, 'bouquet');
                assert.doesNotMatch(svg, /undefined|NaN|\[object/);
                assert.equal(svg.match(/<g\b/g).length, svg.match(/<\/g>/g).length);
                const ids = [...svg.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
                for (const [, used] of svg.matchAll(/url\(#([^)]+)\)/g)) assert.ok(ids.includes(used), used);
            }
        }
    }
});

//? The nine things to do, as knitting: a small motif for the patch and the
//? scarf, and a moving scene for when it is picked. No DOM in here.
//?
//? A scene is drawn from scratch every tick by (brush, t): t is seconds since
//? it was picked, the first five or so tell the story and the rest idles.

import { DIGITS, noise } from '../../components/december/motifs.js';
import { ROW_RATIO } from '../../components/december/knit.js';

const RED = '#b3131f';
const WINE = '#7f0c1b';
const CREAM = '#fff3dc';
const GREEN = '#11603f';
const PINE = '#0b4630';
const BARK = '#5c2412';
const WOOD = '#8f4d26';
const GOLD = '#f7b733';
const AMBER = '#e08a2c';
const PINK = '#ff8f8a';
const SKY = '#7cc6d6';
const LAKE = '#2a7390';
const NIGHT = '#171c4a';
const INK = '#2a0a14';
const SKIN = '#f2bd95';
const SHADE = '#e3cfa8';

const HEART = ['.##.##.', '#######', '#######', '.#####.', '..###..', '...#...'];
const STAR = ['..#..', '.###.', '#####', '.###.', '..#..'];

const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const during = (t, from, to) => clamp((t - from) / (to - from));
const settle = (k) => 1 - (1 - k) ** 3;
const smooth = (k) => k * k * (3 - 2 * k);
const wrap = (v, n) => ((v % n) + n) % n;

export function mix(a, b, k) {
    const part = (hex, at) => parseInt(hex.slice(at, at + 2), 16);
    return `#${[1, 3, 5].map((at) => Math.round(part(a, at) + (part(b, at) - part(a, at)) * k)
        .toString(16).padStart(2, '0')).join('')}`;
}

//? Draws around a middle stitch: rows and columns are offsets from it. `half`
//? is how many columns there are either side, `above`/`below` the same in rows.
export class Brush {
    constructor(grid, row, col, tick = 0) {
        Object.assign(this, { grid, row, col, tick });
        this.half = Math.ceil(grid.cols / 2);
        this.above = row;
        this.below = grid.rows - row;
    }
    //? No colour means leave whatever is already there.
    dot(r, c, color) { if (color) this.grid.set(Math.round(this.row + r), Math.round(this.col + c), color); }
    rect(r, c, tall, wide, color) {
        for (let y = 0; y < tall; y++) {
            for (let x = 0; x < wide; x++) this.dot(r + y, c + x, typeof color === 'function' ? color(y, x) : color);
        }
    }
    //? Everything from row r down, edge to edge.
    floor(r, color) {
        for (let y = Math.round(r); y < this.below; y++) {
            for (let c = -this.half; c <= this.half; c++) this.dot(y, c, typeof color === 'function' ? color(y, c) : color);
        }
    }
    ground(color, fleck) {
        this.floor(-this.above, (r, c) => (fleck && wrap(r, 4) === 0 && wrap(c + (wrap(r, 8) ? 3 : 0), 6) === 0 ? fleck : color));
    }
    //? Round to the eye: stitches are wider than they are tall.
    disc(r, c, radius, color, squash = 1) {
        const tall = (radius * squash) / ROW_RATIO;
        for (let y = -Math.ceil(tall); y <= tall; y++) {
            for (let x = -Math.ceil(radius); x <= radius; x++) {
                if ((x / radius) ** 2 + (y / tall) ** 2 <= 1.02) this.dot(r + y, c + x, typeof color === 'function' ? color(y, x) : color);
            }
        }
    }
    heart(r, c, size, color) {
        for (let y = -Math.ceil(size * 1.5); y <= size * 1.5; y++) {
            for (let x = -Math.ceil(size * 1.3); x <= size * 1.3; x++) {
                const u = x / size, v = (-y * ROW_RATIO) / size + 0.1;
                if ((u * u + v * v - 1) ** 3 - u * u * v ** 3 <= 0) this.dot(r + y, c + x, color);
            }
        }
    }
    line(r0, c0, r1, c1, thick, color) {
        const steps = Math.ceil(Math.max(Math.abs(r1 - r0), Math.abs(c1 - c0), 1));
        for (let i = 0; i <= steps; i++) {
            const r = r0 + ((r1 - r0) * i) / steps, c = c0 + ((c1 - c0) * i) / steps;
            for (let x = 0; x < thick; x++) this.dot(r, c - (thick - 1) / 2 + x, color);
        }
    }
    stamp(bitmap, r, c, ink) { this.grid.stamp(bitmap, Math.round(this.row + r), Math.round(this.col + c), ink); }
    digit(n, r, c, scale, color) {
        DIGITS[n].forEach((line, y) => [...line].forEach((char, x) => {
            if (char === '#') this.rect(r + y * scale, c + x * scale, scale, scale, color);
        }));
    }
    //? Little hearts drifting up and away, one after another.
    hearts(t, from, r, c, colors, spread = 9) {
        for (let i = 0; i < 6; i++) {
            const age = t - from - i * 0.7;
            if (age < 0) continue;
            const life = (age % 4.2) / 4.2;
            const x = c + (noise(i, 4) - 0.5) * 2 * spread + Math.sin(age * 2.4 + i) * 2;
            if (life < 0.94) this.stamp(HEART, r - life * 40, x - 3, colors[i % colors.length]);
        }
    }
}

// ------------------------------------------------------------------ scenes

function coffee(b, t) {
    b.ground(GOLD, AMBER);
    b.floor(18, (r, c) => (r < 19 ? CREAM : wrap(r + Math.floor(noise(Math.floor(c / 9), r) * 2), 5) === 0 ? BARK : WOOD));

    const full = smooth(during(t, 0.7, 2.7));
    const level = 14 - full * 13;
    // Handle, then the cup, then the coffee you can see through it.
    b.disc(6, 12, 7, CREAM);
    b.disc(6, 12, 4, GOLD);
    b.rect(-5, -13, 22, 25, (y, x) => (y > 19 && (x < y - 18 || x > 24 - (y - 18)) ? null : CREAM));
    b.rect(17, -10, 1, 19, SHADE);
    b.rect(-3, -11, 17, 21, (y) => (y - 3 < level ? SHADE : y - 3 < level + 2 && full > 0 ? '#c98a4b' : BARK));

    // The pour: falls in, runs, and stops from the top.
    const head = -b.above + (level + b.above) * during(t, 0.2, 0.7) ** 2;
    const tail = -b.above + (level + b.above) * during(t, 2.4, 2.75) ** 2;
    for (let r = Math.floor(tail); r < head; r++) {
        const sway = Math.round(Math.sin(r * 0.3 + t * 9) * 0.6);
        b.rect(r, -3 + sway, 1, 3, wrap(r - b.tick, 5) ? BARK : WOOD);
    }
    if (t > 0.7 && t < 2.6) {
        for (let i = 0; i < 4; i++) b.dot(level - 1 - noise(b.tick, i) * 5, -2 + (noise(i, b.tick) - 0.5) * 12, BARK);
    }

    const swell = settle(during(t, 2.9, 3.5)) * (1 + 0.07 * Math.sin(t * 6));
    if (swell > 0) b.heart(7, -1, 4.4 * swell, CREAM);

    const rise = during(t, 2.8, 4.2) * 24;
    for (const x of [-8, -1, 6]) {
        for (let r = 0; r < rise; r++) {
            if (wrap(r + b.tick + x, 11) > 7) continue;
            const c = x + Math.sin(r * 0.35 - t * 3 + x) * 1.8;
            b.dot(-7 - r, c, CREAM);
            b.dot(-7 - r, c + 1, CREAM);
        }
    }
    b.hearts(t, 3.5, -12, -1, [RED, CREAM, WINE], 13);
}

function breakfast(b, t) {
    b.ground(SKY, CREAM);
    b.floor(18, (r, c) => {
        const dark = (wrap(Math.floor(r / 3), 2) ? 1 : 0) + (wrap(Math.floor(c / 3), 2) ? 1 : 0);
        return [CREAM, '#e2807c', RED][dark];
    });
    b.disc(19, 0, 22, '#d9e8ea', 0.14);
    b.disc(18, 0, 22, '#ffffff', 0.12);

    const COUNT = 5;
    const wide = [16, 15, 16, 14, 15];
    const shift = [0, 1, -1, 1, 0];
    const landed = (i) => 0.75 + i * 0.42;
    for (let i = 0; i < COUNT; i++) {
        const k = during(t, landed(i) - 0.55, landed(i));
        if (k <= 0) continue;
        const rest = 14 - i * 4;
        const from = -b.above - 8;
        if (k < 1) {
            // Tumbling on the way down.
            const turn = Math.abs(Math.sin(k * Math.PI * 2));
            b.disc(from + (rest - from) * k * k, shift[i], wide[i] * (0.65 + 0.35 * (1 - turn)), (y) => (y < 0 ? '#f8cf7c' : AMBER), 0.2 + turn * 0.45);
            continue;
        }
        const squash = t - landed(i) < 0.14 ? 2 : 0;
        const w = wide[i] + squash;
        b.rect(rest, shift[i] - w + 1, 1, w * 2 - 1, '#f8cf7c');
        b.rect(rest + 1, shift[i] - w, 2, w * 2 + 1, '#efae4f');
        b.rect(rest + 3, shift[i] - w + 1, 1, w * 2 - 1, '#a9581f');
    }

    // Syrup finds its own way down.
    const syrup = during(t, 3.1, 4.3);
    if (syrup > 0) {
        const reach = Math.round(settle(during(syrup, 0, 0.5)) * 12);
        b.rect(-3, -reach, 2, reach * 2 + 1, BARK);
        for (const [c, long] of [[-11, 9], [-6, 15], [1, 7], [7, 17], [11, 11]]) {
            const run = Math.round(during(syrup, 0.3, 1) * long);
            if (reach > Math.abs(c)) { b.rect(-2, c - 1, run, 2, BARK); b.rect(-2 + run, c - 1, 1, 2, WOOD); }
        }
    }
    const butter = during(t, 2.7, 3.05);
    if (butter > 0) b.rect(-6 - (1 - butter ** 2) * 50, -4, 3, 8, (y) => (y ? GOLD : '#ffe28a'));
    const berry = during(t, 4, 4.4);
    if (berry > 0) {
        const r = -10 - (1 - berry ** 2) * 50;
        b.disc(r, 0, 3.4, (y, x) => (noise(x, y) > 0.82 ? GOLD : RED));
        b.stamp(['#.#.#', '.###.'], r - 6, -2, GREEN);
    }
    b.hearts(t, 4.5, -16, 0, [RED, CREAM, PINK], 15);
}

function massage(b, t) {
    b.ground(PINK, '#ffb3ab');
    b.floor(24, (r, c) => (r < 25 ? CREAM : wrap(c + r, 4) === 0 ? RED : WINE));

    const press = (phase) => Math.max(0, Math.sin(t * 4.4 + phase));
    const hands = [{ c: -1, p: press(0) }, { c: 10, p: press(Math.PI) }];

    // Dom, behind the bed in a red jumper.
    b.rect(-12, -3, 24, 17, (y, x) => (y === 0 && (x < 2 || x > 14) ? null : y % 6 === 3 && x % 4 === 2 ? CREAM : RED));
    const nod = Math.round(Math.sin(t * 4.4) * 0.8);
    b.disc(-17 + nod, 5, 5, SKIN);
    b.dot(-17 + nod, 3, INK); b.dot(-17 + nod, 7, INK);
    b.rect(-13 + nod, 4, 1, 3, RED); b.dot(-14 + nod, 3, RED); b.dot(-14 + nod, 7, RED);
    b.dot(-15 + nod, 1, PINK); b.dot(-15 + nod, 9, PINK);
    b.rect(-23 + nod, -1, 3, 13, CREAM);
    b.rect(-31 + nod, 0, 8, 11, (y, x) => (x >= 7 - y && x <= 11 - Math.floor((7 - y) / 2) ? RED : null));
    b.disc(-31 + nod, 9, 2, CREAM);

    // The bed.
    b.rect(12, -23, 5, 46, (y) => (y === 0 ? '#ffffff' : y === 4 ? SHADE : CREAM));
    b.rect(17, -20, 7, 3, BARK); b.rect(17, 17, 7, 3, BARK);
    b.rect(9, -23, 3, 13, SKY);

    // Whoever is under the blanket gives a little where a hand lands.
    const back = (c) => {
        const k = (c + 10) / 31;
        const shape = 9.5 * Math.max(0, 1 - Math.abs(k * 2 - 0.85) ** 2.6 * 0.55) * clamp((21 - c) / 4);
        return hands.reduce((h, hand) => h - 2.6 * hand.p * Math.exp(-(((c - hand.c) / 4) ** 2)), shape);
    };
    for (let c = -9; c <= 21; c++) {
        const top = Math.round(12 - back(c));
        for (let r = top; r < 12; r++) b.dot(r, c, r === top ? CREAM : wrap(c, 5) === 2 && wrap(r, 4) === 1 ? GOLD : GREEN);
    }
    // Head on the pillow, hair up in a towel.
    b.disc(5, -14, 4.6, SKIN);
    b.disc(4, -19, 4.4, CREAM);
    b.rect(0, -18, 4, 4, CREAM);
    for (let y = 0; y < 5; y++) b.dot(2 + y, -20 + (y % 2), SHADE);
    b.rect(5, -15, 1, 3, BARK);
    b.dot(8, -13, RED); b.dot(8, -12, RED); b.dot(7, -11, RED);

    // Knots in the back come undone, one at a time.
    [-6, 4, 14].forEach((c, i) => {
        const at = 1 + i * 1.1;
        const r = 12 - back(c);
        if (t < at) b.stamp(['#.#.#', '.###.', '#.#.#'], r + 1, c - 2, INK);
        else if (t < at + 1.3) b.stamp(HEART, r - 4 - (t - at) * 22, c - 3, CREAM);
    });

    for (const hand of hands) {
        const r = 12 - back(hand.c) - 1;
        b.line(-9, hand.c > 4 ? 12 : -2, r - 2, hand.c, 4, RED);
        b.rect(r - 3, hand.c - 2, 1, 5, CREAM);
        b.rect(r - 2, hand.c - 2, 3, 6, (y, x) => (y === 2 && x % 2 ? '#d99a70' : SKIN));
    }
    b.hearts(t, 4, -2, -15, [RED, CREAM], 5);
}

const PIPS = {
    1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]], 4: [[-1, -1], [1, -1], [-1, 1], [1, 1]],
    5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]], 6: [[-1, -1], [-1, 0], [-1, 1], [1, -1], [1, 0], [1, 1]],
};

function die(b, r, c, half, angle, face, [body, edge, pip]) {
    const cos = Math.cos(angle), sin = Math.sin(angle), reach = Math.ceil(half * 1.5);
    for (let y = -Math.ceil(reach / ROW_RATIO); y <= reach / ROW_RATIO; y++) {
        for (let x = -reach; x <= reach; x++) {
            const u = x * cos + y * ROW_RATIO * sin, v = -x * sin + y * ROW_RATIO * cos;
            if (Math.abs(u) > half || Math.abs(v) > half || Math.abs(u) + Math.abs(v) > half * 1.8) continue;
            const spot = PIPS[face].some(([a, d]) => (u - a * half * 0.52) ** 2 + (v - d * half * 0.52) ** 2 < (half * 0.21) ** 2);
            b.dot(r + y, c + x, spot ? pip : v > half - 1.3 ? edge : body);
        }
    }
}

const PAWN = ['.###.', '#####', '#####', '.###.', '..#..', '.###.', '.###.', '#####', '#####'];

function games(b, t) {
    b.ground(GREEN, PINE);
    // The edge of the board, with its squares.
    b.floor(23, (r, c) => (r === 23 ? CREAM : r > 29 ? PINE : [RED, GOLD, CREAM, SKY][wrap(Math.floor((c + 3) / 7), 4)]));
    b.floor(30, (r) => (r === 30 ? CREAM : WOOD));

    const roll = (delay, side) => {
        const k = during(t, delay, delay + 2.2);
        const x = side * (11 + (1 - settle(k)) * (b.half + 4));
        const bounce = Math.abs(Math.cos(k * Math.PI * 3.5)) * 36 * (1 - k) ** 1.6;
        return { x, y: -2 - bounce, angle: side * (1 - settle(k)) * 11, face: k < 0.82 ? 1 + Math.floor(noise(Math.floor(t * 9), side) * 6) : 6, done: k === 1 };
    };
    const left = roll(0.1, -1), right = roll(0.4, 1);
    die(b, left.y, left.x, 8.5, left.angle, left.face, [CREAM, SHADE, RED]);
    die(b, right.y, right.x, 8.5, right.angle, right.face, [RED, WINE, CREAM]);

    if (right.done) {
        // Double six gets a crown of stars.
        for (let i = 0; i < 9; i++) {
            const turn = (i / 9) * Math.PI * 2 + t * 0.5;
            const out = settle(during(t, 2.6, 3.2)) * (23 + (i % 2) * 3);
            if (noise(i, Math.floor(t * 4)) > 0.15) b.stamp(STAR, -5 + Math.sin(turn) * out * 0.95 - 2, Math.cos(turn) * out - 2, i % 2 ? GOLD : CREAM);
        }
    }
    [RED, GOLD, SKY, CREAM].forEach((color, i) => {
        const at = 2.9 + i * 0.35;
        const k = during(t, at, at + 0.5);
        const again = t > 4.8 ? Math.max(0, Math.sin((t - 4.8) * 5 - i * 0.9)) * 5 : 0;
        if (k <= 0) return;
        const r = 16 - (1 - k) * 18 - Math.sin(k * Math.PI) * 8 - again;
        b.stamp(PAWN, r - 1, -17 + i * 11 - 2, color);
    });
}

const PINE_TREE = ['...#...', '..###..', '..###..', '.#####.', '..###..', '.#####.', '#######', '.#####.', '#######', '#######', '...o...', '...o...'];
const WALKER = {
    top: ['..p..', '.hhh.', '.hhh.', '.www.', '.sss.', '.sss.', '#####', '#####', '#####', '#####', '.###.'],
    legs: [['.b.b.', '.b.b.', 'b...b'], ['..b..', '..b..', '..bb.']],
};

function walker(b, r, c, coat, hat, step) {
    b.stamp([...WALKER.top, ...WALKER.legs[step]], r - 13, c - 2, { '#': coat, h: hat, w: CREAM, p: CREAM, s: SKIN, b: INK });
}

function peak(c) {
    const one = (at, tall, slope) => tall - Math.abs(c - at) * slope;
    return Math.max(one(-14, 17, 0.95), one(5, 12, 0.8), one(22, 20, 0.9), one(-36, 14, 0.7), one(44, 15, 0.7), one(-58, 18, 0.8), one(64, 18, 0.8), 3 + 2 * Math.sin(c * 0.3));
}

function lake(b, t) {
    const dusk = Math.round(smooth(during(t, 0.6, 4.6)) * 10) / 10;
    const day = ['#58b3cc', '#7cc6d6', '#a5d9dd', '#cdeae2', '#fff0c9'];
    const eve = ['#4b4a8c', '#8a5a94', '#d56f86', '#ff9a6b', '#ffcb6e'];
    const shore = 17;
    b.floor(-b.above, (r, c) => {
        const at = clamp((r + 34 + noise(c, r) * 5) / 34 * 4.4, 0, 4);
        return mix(day[Math.floor(at)], eve[Math.floor(at)], dusk);
    });
    const sun = { r: -27 + dusk * 24, c: 7 };
    b.disc(sun.r, sun.c, 5.5, mix('#fff1b8', '#ffe07a', dusk));
    for (let c = -b.half; c <= b.half; c++) {
        const tall = Math.round(peak(c));
        for (let r = 0; r < tall; r++) {
            const snow = r > 9 + noise(c, 3) * 3;
            b.dot(1 - r, c, snow ? mix('#ffffff', '#ffc9bd', dusk) : mix('#4d7d92', '#5b4576', dusk));
        }
    }
    b.floor(2, (r, c) => {
        const glow = Math.abs(c - sun.c) < 2.5 + (r - 2) * 0.28 && noise(r, Math.floor(b.tick / 3) + Math.floor(c / 3)) > 0.42;
        if (glow) return mix('#ffffff', GOLD, 0.3 + dusk * 0.6);
        return noise(Math.floor((c + r * 3 + b.tick / 6) / 4), r) > 0.86 ? mix('#5aa9c0', '#c2708e', dusk) : mix(LAKE, '#4a3f7e', dusk);
    });
    // A swan going the other way.
    b.stamp(['.##......', '.g#......', '..#...##.', '..######.', '..######.', '...####..'], 8, 24 - t * 2.4, { '#': '#ffffff', g: AMBER });

    b.floor(shore, (r, c) => (r < shore + 1 + Math.sin(c * 0.4) ? mix('#ffffff', '#ffd9cc', dusk) : mix(CREAM, '#e9b8b8', dusk * 0.7)));
    for (let i = -6; i <= 6; i++) if (i) b.stamp(PINE_TREE, shore - 9 + (Math.abs(i) % 2) * 3, i * 19 + (i < 0 ? 2 : -8), { '#': PINE, o: BARK });

    const along = -b.half - 8 + settle(during(t, 0.2, 5.4)) * (b.half + 4);
    const walking = t < 5;
    const step = walking ? Math.floor(t * 5) % 2 : 0;
    for (let c = -b.half + wrap(b.half, 3); c < along - 5; c += 3) b.dot(shore + 16 + (wrap(c, 2) ? 2 : 0), c, mix(SHADE, '#b98a99', dusk));
    walker(b, shore + 16, along, RED, GREEN, step);
    walker(b, shore + 16, along + 8, GOLD, RED, 1 - step);
    b.dot(shore + 13, along + 3, SKIN); b.dot(shore + 13, along + 4, SKIN); b.dot(shore + 13, along + 5, SKIN);
    b.hearts(t, 4.8, shore - 4, along + 4, [RED, CREAM], 4);
}

const HOUSE = ['....#....', '...###...', '..#####..', '.#######.', '#########', '.wwwwwww.', '.wllwwww.', '.wllwllw.', '.wwwwllw.'];

export const WAYS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];

function anywhere(b, t, way = 1) {
    b.ground(CREAM, GOLD);
    const goal = (way / WAYS.length) * Math.PI * 2;
    const sx = Math.sin(goal), sy = -Math.cos(goal);

    // Something to find, whichever way it is.
    const pop = settle(during(t, 0, 0.6));
    const finds = [
        [0, -37, HEART, RED], [18, -31, PINE_TREE, { '#': GREEN, o: BARK }], [18, 28, HOUSE, { '#': RED, w: WOOD, l: GOLD }],
        [0, 34, STAR, AMBER], [-18, 28, PINE_TREE, { '#': GREEN, o: BARK }], [-18, -31, HOUSE, { '#': RED, w: WOOD, l: GOLD }],
    ];
    for (const [c, r, bitmap, ink] of finds) {
        b.stamp(bitmap, r * (0.7 + 0.3 * pop) - bitmap.length / 2, c - Math.floor(bitmap[0].length / 2), ink);
    }

    // Boots, off in whatever direction it turns out to be.
    const boots = Math.floor((t - 3) * 5);
    for (let i = 0; i <= boots; i++) {
        const out = 20 + i * 5;
        const side = i % 2 ? 2.4 : -2.4;
        const c = sx * out - sy * side, r = (sy * out + sx * side) / ROW_RATIO;
        if (Math.abs(c) > b.half + 6 || Math.abs(r) > b.above + b.below) break;
        b.disc(r + sy * 1.4, c + sx * 1.4, 1.5, WINE);
        b.disc(r - sy * 1.6, c - sx * 1.6, 1.1, WINE);
    }

    b.disc(0, 0, 17, WINE);
    b.disc(0, 0, 15.6, GOLD);
    b.disc(0, 0, 13.4, '#ffffff');
    for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        const long = i % 4 === 0 ? 3 : i % 2 === 0 ? 2 : 1;
        for (let k = 0; k < long; k++) {
            const c = Math.sin(a) * (12 - k), r = (-Math.cos(a) * (12 - k)) / ROW_RATIO;
            b.dot(r, c, i % 4 ? SHADE : GREEN);
        }
    }
    // Spins hard, overshoots, and makes up its mind.
    const k = during(t, 0.1, 2.9);
    const wobble = t > 2.2 ? Math.sin((t - 2.2) * 9) * 0.22 * Math.exp(-(t - 2.2) * 1.7) : 0;
    const angle = goal + (1 - settle(k)) * Math.PI * 9 + wobble;
    const ux = Math.sin(angle), uy = -Math.cos(angle);
    for (let r = -14; r <= 14; r++) {
        for (let c = -11; c <= 11; c++) {
            const y = r * ROW_RATIO;
            const along = c * ux + y * uy, off = Math.abs(-c * uy + y * ux);
            if (Math.abs(along) < 10.5 && off < 3.2 * (1 - Math.abs(along) / 10.5)) b.dot(r, c, along > 0 ? RED : LAKE);
        }
    }
    b.disc(0, 0, 1.4, GOLD);
}

//? Two people seen from behind, leaning together once they are comfortable.
function couple(b, r, t, from) {
    const lean = settle(during(t, from, from + 1)) * 2.6;
    for (const side of [-1, 1]) {
        const c = side * (8 - lean);
        b.disc(r + 7, c, 7, side < 0 ? GREEN : RED);
        b.disc(r, c, 4.4, side < 0 ? BARK : WOOD);
        b.disc(r - 5, c + side * 0.5, side < 0 ? 2.2 : 0.1, BARK);
    }
    // One hat between them, on Dom.
    const c = 8 - lean;
    b.rect(r - 4, c - 4, 2, 9, CREAM);
    b.rect(r - 9, c - 3, 5, 8, (y, x) => (x >= 4 - y && x <= 7 - (y < 2 ? 1 : 0) ? RED : null));
    b.disc(r - 9, c + 4, 1.5, CREAM);
}

function movie(b, t) {
    b.ground(INK, '#451120');
    const lit = t > 1.2;
    b.rect(-25, -21, 32, 43, INK);
    const show = during(t, 4, 4.5);
    b.rect(-24, -20, 30, 41, (y, x) => {
        if (!lit) return '#6b5a50';
        if (show > 0) return noise(x, y) > 0.965 && noise(x + y, Math.floor(t * 3)) > 0.3 ? CREAM : NIGHT;
        // Film leader: a hand sweeping round the number.
        const u = x - 20, v = (y - 14.5) * ROW_RATIO;
        const sweep = wrap(Math.atan2(u, -v), Math.PI * 2) / (Math.PI * 2);
        const far = Math.hypot(u, v);
        if (Math.abs(far - 11) < 0.6) return INK;
        return sweep < wrap(t - 1.2, 0.9333) / 0.9333 ? '#dcc59a' : CREAM;
    });
    if (lit && show === 0) b.digit(3 - Math.min(2, Math.floor((t - 1.2) / 0.9333)), -18, -5, 2, INK);
    if (show > 0) b.heart(-9, 0, settle(show) * (9.5 + Math.sin(t * 5) * 0.8), RED);

    // Curtains, drawn apart.
    const open = smooth(during(t, 0.4, 1.7));
    const edge = open * 20;
    for (let c = -b.half; c <= b.half; c++) {
        if (Math.abs(c) < edge) continue;
        const fold = wrap(Math.floor(Math.abs(c) - edge * 0.75), 5);
        b.rect(-32, c, 43, 1, (y) => (y > 40 ? GOLD : fold === 0 ? WINE : fold === 3 ? '#cf3040' : RED));
    }
    for (let c = -b.half; c <= b.half; c++) {
        const swag = Math.round(5 + 3 * Math.sin((wrap(c + 6, 12) / 12) * Math.PI));
        b.rect(-b.above, c, b.above - 32 + swag, 1, (y) => (y === b.above - 33 + swag ? GOLD : wrap(c, 4) === 0 ? WINE : RED));
    }

    couple(b, 15, t, 4.2);
    b.floor(23, (r, c) => (r < 25 && wrap(c + 11, 22) < 2 ? null : wrap(c + 11, 22) < 2 ? INK : r === 23 ? '#cf3040' : WINE));
    // Popcorn gets excited.
    if (t > 3.8) {
        for (let i = 0; i < 9; i++) {
            const k = wrap(t * 0.8 + i / 9, 1);
            b.dot(22 - Math.sin(k * Math.PI) * (12 + noise(i) * 14), (noise(i, 2) - 0.5) * 34 * k, i % 3 ? CREAM : GOLD);
            b.dot(22 - Math.sin(k * Math.PI) * (12 + noise(i) * 14), (noise(i, 2) - 0.5) * 34 * k + 1, CREAM);
        }
    }
}

function series(b, t) {
    b.ground(PINE, GREEN);
    // Rabbit ears, then the set.
    b.line(-22, -1, -33, -10, 1, CREAM); b.line(-22, 1, -31, 11, 1, CREAM);
    b.disc(-33, -10, 1.4, RED); b.disc(-31, 11, 1.4, RED);
    b.rect(-22, -20, 29, 41, (y, x) => ((y === 0 || y === 28) && (x === 0 || x === 40) ? null : y > 26 ? BARK : WOOD));
    b.rect(-20, -18, 25, 29, INK);
    for (const r of [-17, -10]) b.disc(r, 15.5, 2.4, GOLD);
    for (let i = 0; i < 4; i++) b.rect(-4 + i * 2, 13, 1, 6, BARK);
    b.line(7, -13, 14, -16, 2, BARK); b.line(7, 13, 14, 16, 2, BARK);

    const SCREEN = { r: -19, c: -17, tall: 23, wide: 27 };
    const on = (y, x, color) => b.dot(SCREEN.r + y, SCREEN.c + x, color);
    const fill = (color) => b.rect(SCREEN.r, SCREEN.c, SCREEN.tall, SCREEN.wide, color);
    if (t > 0.4 && t < 0.8) {
        const w = Math.round(during(t, 0.4, 0.6) * 13), h = Math.round(during(t, 0.6, 0.8) * 11);
        for (let y = 11 - h; y <= 11 + h; y++) for (let x = 13 - w; x <= 13 + w; x++) on(y, x, CREAM);
    } else if (t >= 0.8 && t < 1.7) {
        fill((y, x) => [CREAM, INK, SHADE, '#7a6a66'][Math.floor(noise(x + b.tick * 7, y) * 4)]);
    } else if (t >= 1.7) {
        // One more episode. And one more. It gets faster, because it does.
        const lengths = [1.2, 1, 0.8, 0.7];
        let left = t - 1.7, episode = 1;
        for (; episode < 9 && left > (lengths[episode - 1] ?? 0.6); episode++) left -= lengths[episode - 1] ?? 0.6;
        const part = episode === 9 ? 1 : left / (lengths[episode - 1] ?? 0.6);
        const [paper, ink] = [[RED, CREAM], [GOLD, WINE], [LAKE, CREAM], [PINK, WINE], [NIGHT, GOLD]][episode % 5];
        fill(paper);
        for (let y = -5; y <= 5; y++) for (let x = 0; x <= 5 - Math.abs(y); x++) on(10 + y, 4 + x, ink);
        b.digit(episode, SCREEN.r + 1, SCREEN.c + 13, 2, ink);
        for (let x = 0; x < 23; x++) on(21, 2 + x, x / 22 <= part ? CREAM : INK);
    }

    couple(b, 16, t, 2.4);
    // Sofa back, and one blanket for both.
    b.floor(24, (r, c) => {
        if (Math.abs(c) > 23) return r < 27 ? null : r < 28 && Math.abs(c) < 40 ? CREAM : PINE;
        if (r < 25 && Math.abs(c) > 21) return null;
        return Math.abs(c) < 15 ? (wrap(r, 6) < 2 || wrap(c + 1, 6) < 2 ? CREAM : RED) : r === 24 ? '#f3a05a' : AMBER;
    });
    b.hearts(t, 4.6, 8, 0, [PINK, CREAM], 5);
}

function sauna(b, t) {
    const clear = during(t, 4.4, 5.8);
    b.floor(-b.above, (r, c) => {
        const twinkle = noise(c * 3, r) > 0.978;
        return twinkle ? (noise(c + r, Math.floor(b.tick / 5)) > 0.25 ? CREAM : '#5a62a0') : r > 4 ? '#222a63' : NIGHT;
    });
    // The northern lights, for whoever stuck it out.
    if (clear > 0) {
        for (let c = -b.half; c <= b.half; c++) {
            const base = -21 + Math.sin(c * 0.13 + t * 0.6) * 5 + Math.sin(c * 0.05 - t * 0.4) * 3;
            const tall = (9 + 6 * noise(Math.floor(c / 2), Math.floor(t * 2))) * clear;
            for (let k = 0; k < tall; k++) {
                if (noise(c, k) < (k / tall) * 0.75) continue;
                b.dot(base - k, c, k < tall * 0.35 ? '#5fd6a0' : k < tall * 0.7 ? '#2f9a83' : '#6a5bb0');
            }
        }
    }
    b.disc(-26, 15, 5, CREAM);
    b.disc(-28, 17.5, 4.6, NIGHT);

    b.floor(17, (r, c) => (noise(c, r) > 0.95 ? '#cfd8ea' : '#f2f4fb'));
    for (const c of [-36, -24, 18, 30, 42, -48]) b.stamp(PINE_TREE, 7 + (wrap(c, 4) ? 2 : 0), c, { '#': PINE, o: BARK });

    // The hut: planks, a snowy roof, a chimney.
    b.rect(-17, 7, 9, 4, BARK); b.rect(-18, 6, 2, 6, '#f2f4fb');
    b.rect(-1, -14, 20, 29, (y, x) => (y % 4 === 3 ? BARK : noise(Math.floor(x / 5), y) > 0.85 ? '#a35c30' : WOOD));
    for (let y = 0; y < 13; y++) {
        const w = Math.round(3 + y * 1.25);
        b.rect(-13 + y, -w, 1, w * 2 + 1, (_, x) => (y < 4 || x < 3 || x > w * 2 - 3 ? '#f2f4fb' : BARK));
    }
    const warm = t > 0.5 && (t > 0.9 || Math.floor(t * 12) % 2);
    const light = warm ? (noise(Math.floor(t * 7)) > 0.5 ? GOLD : '#ffc64f') : '#2a1a2a';
    b.rect(3, -11, 9, 12, CREAM); b.rect(4, -10, 7, 10, light);
    if (warm) {
        // Two heads in the window, pinker by the minute.
        const flush = mix(SKIN, '#ff7a6a', during(t, 1.4, 4));
        for (const c of [-8, -3]) { b.rect(7, c - 1, 3, 3, flush); b.rect(10, c - 1, 1, 4, CREAM); b.rect(6, c - 1, 1, 3, BARK); }
        for (let r = 17; r < 23; r++) for (let c = -12 - (r - 17); c < 2; c++) if (wrap(r + c, 2)) b.dot(r, c, '#ffdf9c');
    }
    b.rect(3, 4, 16, 8, (y, x) => (x === 0 || x === 7 || y === 0 ? CREAM : BARK)); b.dot(11, 10, GOLD);
    for (let i = 0; i < 7 && warm; i++) {
        const k = wrap(t * 0.35 + i / 7, 1);
        b.disc(-19 - k * 24, 9 + Math.sin(k * 7 + t) * 2 + k * 5, 1 + k * 2.6, '#cfd8ea');
    }

    // The ladle goes on the stones: everything disappears, then comes back.
    const fog = smooth(during(t, 1.7, 3.2)) * (1 - smooth(during(t, 3.7, 5.2)));
    if (fog > 0) {
        b.floor(-b.above, (r, c) => {
            const cloud = Math.sin(c * 0.22 + t * 1.6) + Math.sin(r * 0.19 - t * 2.4 + c * 0.07) + Math.sin((c - r) * 0.12 + t) + noise(c, r) * 0.9;
            const far = Math.hypot(c + 3, r - 8) / 48;
            const thick = cloud / 7.8 + 0.42 + fog * 1.7 - far * (1.3 - fog) - 1;
            return thick > 0.35 ? '#ffffff' : thick > 0.12 ? '#e4eaf5' : thick > 0 ? '#c3cde4' : null;
        });
    }
    const streak = during(t, 6, 6.7);
    if (streak > 0 && streak < 1) b.line(-44 + streak * 22, 24 - streak * 44, -47 + streak * 22, 31 - streak * 44, 2, '#ffffff');
}

export const SCENES = { coffee, breakfast, massage, games, lake, anywhere, movie, series, sauna };
//? Seconds until the scene has said what it has to say.
export const CLIMAX = { coffee: 3.7, breakfast: 4.6, massage: 4.3, games: 4.3, lake: 5, anywhere: 3.6, movie: 4.6, series: 4.8, sauna: 5.4 };

// ------------------------------------------------------------------- icons

//? 17 stitches wide, 17 rows tall. `ground` is the colour of the patch.
export const ICONS = {
    coffee: {
        ground: GOLD, ink: { c: CREAM, b: BARK, r: RED, s: SHADE },
        rows: [
            '.....c....c......',
            '....c....c.......',
            '....c....c.......',
            '.....c....c......',
            '.....c....c......',
            '.................',
            '..bbbbbbbbbbb....',
            '..ccccccccccccc..',
            '..ccccccccccc..c.',
            '..cccrrcrrccc..c.',
            '..cccrrrrrccc..c.',
            '..cccrrrrrccc.cc.',
            '..ccccrrrcccccc..',
            '...ccccrcccc.....',
            '....ccccccc......',
            '.sssssssssssss...',
            '...sssssssss.....',
        ],
    },
    breakfast: {
        ground: SKY, ink: { r: RED, g: GREEN, y: '#ffe28a', b: BARK, l: '#f8cf7c', m: AMBER, w: '#ffffff' },
        rows: [
            '.......g.g.......',
            '.......rrr.......',
            '......rrrrr......',
            '.......rrr.......',
            '......yyyyy......',
            '...bbbbbbbbbbb...',
            '..lbblllbbllbbl..',
            '..mbbmmmbbmmbbm..',
            '...lbllllblllb...',
            '..lllllllblllll..',
            '..mmmmmmmmmmmmm..',
            '...lllllllllll...',
            '..lllllllllllll..',
            '..mmmmmmmmmmmmm..',
            'wwwwwwwwwwwwwwwww',
            '..wwwwwwwwwwwww..',
            '.................',
        ],
    },
    massage: {
        ground: PINK, ink: { t: CREAM, d: SHADE, s: SKIN, e: BARK, r: RED, g: GREEN },
        rows: [
            '......tttttt.....',
            '....ttttdttttt...',
            '...tttdttttdttt..',
            '...ttdttttttdtt..',
            '...tdtttttttttd..',
            '...ttttttttttt...',
            '....sssssssss....',
            '....sssssssss....',
            '....seessseess...',
            '....sssssssss....',
            '....srsssssrs....',
            '....sssrsrsss....',
            '.....sssrsss.....',
            '......sssss......',
            '.....tttttttt....',
            '...tttttttttttt..',
            '..tttttttttttttt.',
        ],
    },
    games: {
        ground: GREEN, ink: { c: CREAM, r: RED, d: SHADE, g: GOLD },
        rows: [
            '.ccccccccc.......',
            'ccccccccccc......',
            'ccrrcccrrcc......',
            'ccrrcccrrcc......',
            'ccccccccccc......',
            'ccccrrrcccc......',
            'ccccrrrc.........',
            'cccccccc.rrrrrrr.',
            'ccrrcccc.rcrrrcrr',
            'ccrrccc.rrrrrrrrr',
            'cccccccc.rrrrrrrr',
            '.ccccccc.rrrcrrrr',
            '........rrrrrrrrr',
            '.........rrrrrrrr',
            '.........rcrrrcrr',
            '.........rrrrrrr.',
            '.................',
        ],
    },
    lake: {
        ground: '#a5d9dd', ink: { y: GOLD, m: '#4d7d92', w: '#ffffff', b: LAKE, l: '#7cc6d6' },
        rows: [
            '.................',
            '............yyy..',
            '...........yyyyy.',
            '.....w.....yyyyy.',
            '....www....yyyyy.',
            '...wwwww....yyy..',
            '...wmwmw.........',
            '..mmmmmmm...w....',
            '.mmmmmmmmm.www...',
            '.mmmmmmmmmmwmwm..',
            'mmmmmmmmmmmmmmmm.',
            'bbbbbbbbbbbbbbbbb',
            'bbllllbbbbbyyybbb',
            'bbbbbbbbbbbbbbbbb',
            'bbbbbbblllbbyybbb',
            'blllbbbbbbbbbbbbb',
            'bbbbbbbbbbbbblllb',
        ],
    },
    anywhere: {
        ground: CREAM, ink: { r: RED, g: GREEN, b: BARK, w: CREAM },
        rows: [
            '.......bb........',
            '.rrrrrrrrrrrr....',
            '.rrrrrrrrrrrrr...',
            '.rrwwrwwrwwrrrr..',
            '.rrrrrrrrrrrrr...',
            '.rrrrrrrrrrrr....',
            '.......bb........',
            '...ggggggggggggg.',
            '..gggggggggggggg.',
            '.ggggwwgwwgwwggg.',
            '..gggggggggggggg.',
            '...ggggggggggggg.',
            '.......bb........',
            '.......bb........',
            '.......bb........',
            '.......bb........',
            '....gggbbggg.....',
        ],
    },
    movie: {
        ground: '#5a1024', ink: { c: CREAM, k: INK, g: GOLD, r: RED },
        rows: [
            '.............cc..',
            '..........kkccc..',
            '.......cckkkccc..',
            '....kkccckkkc....',
            '..cckkkcckk......',
            '..cckkkc.........',
            '..cckk...........',
            '..cckkccckkccckk.',
            '..ckkccckkccckkc.',
            '..kkkkkkkkkkkkkk.',
            '..kkkkkgkkkkkkkk.',
            '..kkkkkgggkkkkkk.',
            '..kkkkkgggggkkkk.',
            '..kkkkkgggkkkkkk.',
            '..kkkkkgkkkkkkkk.',
            '..kkkkkkkkkkkkkk.',
            '.................',
        ],
    },
    series: {
        ground: '#f3a05a', ink: { w: BARK, a: BARK, s: SKY, c: CREAM, g: GOLD, r: RED },
        rows: [
            '....a.....a......',
            '.....a...a.......',
            '......a.a........',
            '.......a.........',
            '.wwwwwwwwwwwwwww.',
            '.wssssssssssswww.',
            '.wssssrsssssswgw.',
            '.wssssrrrsssswww.',
            '.wssssrrrrrsswgw.',
            '.wssssrrrsssswww.',
            '.wssssrsssssswww.',
            '.wssssssssssswcw.',
            '.wcccccccsssswcw.',
            '.wwwwwwwwwwwwwww.',
            '...ww.......ww...',
            '..ww.........ww..',
            '.................',
        ],
    },
    sauna: {
        ground: NIGHT, ink: { w: WOOD, b: BARK, s: '#f2f4fb', g: GOLD, y: CREAM },
        rows: [
            '..yy.......s.....',
            '.yy.......s......',
            '.yy........s..y..',
            '..yy......s......',
            '........s.bb.....',
            '.y.....sssbb.....',
            '......sssssb.....',
            '....sssbbbsss....',
            '...sssbbbbbsss...',
            '..sssbbbbbbbsss..',
            '...wwwwwwwwwww...',
            '...wggggwwbbbw...',
            '...wggggwwbbbw...',
            '...wggggwwbbgw...',
            '...wwwwwwwbbbw...',
            'sssssssssssssssss',
            'sssssssssssssssss',
        ],
    },
};

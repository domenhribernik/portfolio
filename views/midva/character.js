// views/midva: draws a character from its recipe, as cut paper.
//
// Pure strings, no DOM, so the same code draws the page, the thumbnails and
// (later) the widget image. Every id here is also in parts.json, which is what
// the server validates against; tests/midva-character.test.mjs holds them equal.
//
// The canvas is 240 wide, y from -14 to 320, one angle only: everyone is turned
// slightly to the right. To face left, flip the whole figure, never redraw it.
//
// Adding a part: one entry below plus its id in parts.json. Expressions are
// computed from an eye's or mouth's numbers, so a new one needs no extra faces.

let count = 0; // gives every <svg> its own filter ids

const INK = '#2a1a14';
const LIPS = '#8d2a2a';
const COLLAR = '#fff6e4';

const el = (d, fill, more = '') => `<path d="${d}" fill="${fill}"${more}/>`;
const line = (d, stroke, width, more = '') =>
    `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"${more}/>`;
const oval = (x, y, rx, ry, fill, more = '') => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${fill}"${more}/>`;
const dots = (list, fill) => list.map(([x, y, r]) => oval(x, y, r, r, fill)).join('');

// ------------------------------------------------------------------ colours

export const SKIN = {
    'tone-1': { label: 'Porcelain', base: '#fbdcc4', shade: '#e8ae8c' },
    'tone-2': { label: 'Peach', base: '#f2c29b', shade: '#d99a6e' },
    'tone-3': { label: 'Honey', base: '#dda274', shade: '#bd7c4e' },
    'tone-4': { label: 'Chestnut', base: '#b1734a', shade: '#8f5633' },
    'tone-5': { label: 'Cocoa', base: '#855136', shade: '#653a25' },
};
export const HAIR_COLOR = {
    black: { label: 'Black', base: '#2c2628', light: '#4a4043' },
    'dark-brown': { label: 'Dark brown', base: '#4a2d20', light: '#6b4431' },
    brown: { label: 'Brown', base: '#74482c', light: '#966540' },
    auburn: { label: 'Auburn', base: '#a5522b', light: '#c97642' },
    copper: { label: 'Copper', base: '#c9552a', light: '#e57f49' },
    blonde: { label: 'Blonde', base: '#dba545', light: '#f1c871' },
    grey: { label: 'Grey', base: '#9b938c', light: '#bfb8b1' },
    pink: { label: 'Pink', base: '#d9688a', light: '#f094ae' },
};
export const EYE_COLOR = {
    brown: { label: 'Brown', base: '#5a3018' },
    hazel: { label: 'Hazel', base: '#8a6420' },
    green: { label: 'Green', base: '#3f7a45' },
    blue: { label: 'Blue', base: '#2f6ea8' },
    grey: { label: 'Grey', base: '#66727d' },
};
export const TOP_COLOR = {
    moss: { label: 'Moss', base: '#4f7a5b' },
    tomato: { label: 'Tomato', base: '#d9503f' },
    marigold: { label: 'Marigold', base: '#eeb02f' },
    navy: { label: 'Navy', base: '#3b5a9a' },
    plum: { label: 'Plum', base: '#7b4168' },
    cream: { label: 'Cream', base: '#f0dfc0' },
};

// -------------------------------------------------------------------- parts

// Both faces share the skull, so every hairstyle fits either. Only the jaw differs.
const FACE = {
    round: { label: 'Round', d: 'M62 100C62 57 90 38 121 38C157 38 178 66 177 98C176 139 153 160 122 160C86 160 62 139 62 100Z' },
    oval: { label: 'Oval', d: 'M62 100C62 57 90 38 121 38C157 38 178 66 177 98C176 126 160 166 127 167C95 167 64 132 62 100Z' },
};

const CURLS = [[65, 98, 13], [63, 79, 16], [72, 59, 18], [89, 43, 19], [111, 35, 20], [134, 36, 19], [154, 46, 17], [168, 63, 13]];
const FRINGE_CURLS = [[92, 64, 15], [113, 58, 15], [135, 59, 13], [152, 65, 10]];
const AFRO = [[52, 112, 16], [44, 90, 19], [46, 65, 21], [58, 42, 22], [78, 23, 22], [103, 13, 23], [130, 12, 23], [155, 21, 22], [174, 38, 20], [185, 60, 18], [188, 82, 14]];
const AFRO_FRINGE = [[70, 88, 12], [77, 71, 14], [94, 58, 15], [115, 52, 15], [136, 53, 14], [155, 62, 13], [169, 77, 10]];

// back is drawn behind the body, front over the face. Each returns a list of
// layers, and every layer is its own piece of paper with its own shadow.
const HAIR = {
    'short-curly': {
        label: 'Curls',
        front: (c) => [dots(CURLS, c.base), dots(FRINGE_CURLS, c.light)],
    },
    crop: {
        label: 'Crop',
        front: (c) => [
            el('M58 108C49 62 72 28 118 24C158 20 188 50 180 96C177 84 173 75 165 67C140 75 106 71 86 67C77 77 74 90 73 106C68 113 60 114 58 108Z', c.base),
            el('M86 67C92 42 126 28 158 42C170 48 175 60 165 67C140 75 106 71 86 67Z', c.light),
        ],
    },
    buzz: {
        label: 'Buzz cut',
        front: (c) => [el('M61 106C55 62 84 34 121 34C158 34 182 62 178 98C176 84 172 74 164 66C138 60 104 60 84 70C75 80 72 92 71 104C68 110 63 111 61 106Z', c.base)],
    },
    afro: {
        label: 'Afro',
        back: (c) => [dots(AFRO, c.base) + oval(116, 70, 66, 62, c.base)],
        front: (c) => [dots(AFRO_FRINGE, c.light)],
    },
    bob: {
        label: 'Bob',
        back: (c) => [el('M56 80C44 112 46 142 52 158C66 172 92 168 104 160L152 157C172 164 188 152 186 130C190 90 172 40 122 34C84 30 62 52 56 80Z', c.base)],
        front: (c) => [
            el('M55 124C46 58 84 24 122 24C166 24 193 60 184 118C179 112 176 102 175 88C142 96 104 96 77 88C74 104 72 116 67 126C62 131 56 130 55 124Z', c.base),
            el('M77 88C78 72 86 58 98 48C122 42 150 46 163 58C171 68 175 78 175 88C142 96 104 96 77 88Z', c.light),
        ],
    },
    bun: {
        label: 'Bun',
        back: (c) => [oval(84, 18, 25, 23, c.base) + line('M70 20C72 6 92 4 98 16', c.light, 4)],
        front: (c) => [
            el('M59 108C49 56 84 26 122 26C164 26 187 58 179 102C175 82 160 66 138 60C110 62 84 76 73 104C70 113 61 115 59 108Z', c.base),
            line('M72 72C82 52 100 42 122 40M84 78C96 62 114 54 134 53', c.light, 4),
        ],
    },
    'long-side': {
        label: 'Long, side parting',
        back: (c) => [el('M60 72C38 108 54 146 36 192C58 210 92 204 104 186L158 178C184 160 182 112 178 80C168 30 82 22 60 72Z', c.base)],
        front: (c) => [
            el('M57 112C46 52 86 25 123 26C164 26 189 58 180 106C176 86 164 72 147 60C132 80 100 88 80 84C70 92 64 102 57 112Z', c.base),
            el('M147 60C132 80 100 88 80 84C92 58 118 44 140 42Z', c.light),
        ],
    },
    'long-wavy': {
        label: 'Long waves',
        back: (c) => [el('M58 66C28 92 50 118 34 144C22 166 44 176 34 200C54 218 90 210 108 190L152 186C174 204 194 190 187 170C200 154 180 138 190 116C194 88 182 58 160 44C130 26 82 34 58 66Z', c.base)],
        front: (c) => [
            el('M130 30C164 26 190 58 184 114C182 124 176 122 175 111C173 86 154 70 130 30Z', c.base),
            el('M132 29C90 22 52 52 53 114C55 128 65 130 71 118C75 92 102 82 132 29Z', c.base),
            line('M118 42C92 50 72 70 66 98M150 44C166 56 175 74 177 92', c.light, 4),
        ],
    },
};

// Every eye is an iris the size of rx by ry. white adds the ring around it.
const EYES = {
    round: { label: 'Round', rx: 6.4, ry: 8.6 },
    almond: { label: 'Almond', rx: 5.8, ry: 6.8, almond: true },
    wide: { label: 'Wide', rx: 5.4, ry: 6.6, white: true },
};
const BROWS = {
    soft: { label: 'Soft', width: 4.2, arch: 6 },
    straight: { label: 'Straight', width: 4.6, arch: 1 },
    bushy: { label: 'Bushy', width: 7.4, arch: 4.5 },
};
const NOSE = {
    small: { label: 'Small', draw: (s) => el('M134 110Q147 119 140 124Q133 126 130 121Z', s.shade) },
    button: { label: 'Button', draw: (s) => oval(139, 119, 7, 5.6, s.shade) },
    long: { label: 'Long', draw: (s) => el('M136 98Q151 118 143 125Q134 128 129 122Q135 112 136 98Z', s.shade) },
};
const MOUTH = {
    wide: { label: 'Wide', w: 17.5 },
    small: { label: 'Small', w: 11 },
    full: { label: 'Full lips', w: 14, lips: true },
};
const BEARD_SHAPE = 'M58 102C68 118 80 126 98 127C114 128 124 125 138 126C154 125 168 121 181 104L184 172L56 172Z';
const BEARD = {
    stubble: { label: 'Stubble' },
    full: { label: 'Full beard' },
    moustache: { label: 'Moustache' },
};
const GLASSES = {
    round: { label: 'Round', d: 'M95 106a17 17 0 1 0 34 0a17 17 0 1 0 -34 0M138 106a14.5 16 0 1 0 29 0a14.5 16 0 1 0 -29 0M129 104Q133 100 138 104M95 103L68 100' },
    square: { label: 'Square', d: 'M99 92H125Q129 92 129 96V113Q129 120 122 120H103Q95 120 95 112V96Q95 92 99 92ZM142 92H163Q167 92 167 96V112Q167 120 160 120H145Q138 120 138 113V96Q138 92 142 92ZM129 101Q133 97 138 101M95 100L68 98' },
};
const EXTRAS = {
    freckles: { label: 'Freckles' },
    lashes: { label: 'Lashes' },
    mole: { label: 'Beauty mark' },
    earrings: { label: 'Earring' },
};

/** Everything a person can pick, by recipe field. The builder is drawn from this. */
export const ART = {
    skin: SKIN, face: FACE, hair: HAIR, hairColor: HAIR_COLOR, eyes: EYES, eyeColor: EYE_COLOR,
    brows: BROWS, nose: NOSE, mouth: MOUTH, topColor: TOP_COLOR,
    beard: BEARD, glasses: GLASSES, extras: EXTRAS,
};
export const EXPRESSIONS = ['happy', 'sleepy', 'surprised'];

/** Someone friendly to stand in until a real character exists. */
export const DEFAULT = {
    skin: 'tone-2', face: 'round', hair: 'crop', hairColor: 'brown', eyes: 'round', eyeColor: 'brown',
    brows: 'soft', nose: 'small', mouth: 'wide', topColor: 'moss', beard: null, glasses: null, extras: [],
};

/** Every id by kind of choice: exactly one, one or none, any number. parts.json says the same. */
export const PARTS = { one: {}, optional: {}, many: {} };
for (const [field, fallback] of Object.entries(DEFAULT)) {
    const kind = Array.isArray(fallback) ? 'many' : (fallback === null ? 'optional' : 'one');
    PARTS[kind][field] = Object.keys(ART[field]);
}

/** A recipe that can always be drawn: a part that no longer exists falls back. */
export function complete(recipe) {
    const from = recipe ?? {};
    const out = {};
    for (const [field, fallback] of Object.entries(DEFAULT)) {
        const has = (id) => typeof id === 'string' && Object.hasOwn(ART[field], id);
        out[field] = Array.isArray(fallback)
            ? (Array.isArray(from[field]) ? from[field].filter(has) : [])
            : (has(from[field]) ? from[field] : fallback);
    }
    return out;
}

// ------------------------------------------------------------------ drawing

const NEAR = { x: 112, y: 106, scale: 1 };
const FAR = { x: 152, y: 106, scale: 0.9 };

function drawEye(kind, color, mood, { x, y, scale }, lashes) {
    const w = (kind.white ? 9.5 : kind.rx + 2.4) * scale;
    // Lashes sit on the outer corner of each eye: away from the nose.
    const side = x === NEAR.x ? -1 : 1;
    if (mood === 'sleepy') {
        const lash = lashes ? `M${x + side * w} ${y}l${side * 4} 2.5M${x + side * w * 0.6} ${y + 4}l${side * 3} 4` : '';
        return line(`M${x - w} ${y}Q${x} ${y + 9} ${x + w} ${y}${lash}`, INK, lash ? 3.4 : 4);
    }
    const grow = mood === 'surprised' ? 1.2 : 1;
    const rx = kind.rx * scale * grow;
    const ry = kind.ry * grow;
    const top = kind.white ? 10.5 * grow : ry;
    let out = '';
    if (kind.white) out += oval(x, y, 9.5 * scale * grow, 10.5 * grow, '#fffdf8');
    if (kind.almond) {
        const a = 10.5 * scale * grow;
        const h = 9.5 * grow;
        out += el(`M${x - a} ${y + 1}Q${x} ${y - h * 1.35} ${x + a} ${y - 1}Q${x} ${y + h * 1.2} ${x - a} ${y + 1}Z`, '#fffdf8')
            + line(`M${x - a} ${y + 1}Q${x} ${y - h * 1.35} ${x + a} ${y - 1}`, INK, 3);
    }
    out += oval(x, y, rx, ry, color.base) + oval(x + 0.4, y + 0.4, rx * 0.62, ry * 0.66, INK)
        + oval(x + 2, y - ry * 0.4, 2.2, 2.2, '#fff');
    if (lashes) {
        const lx = x + side * rx * (kind.white ? 1.35 : 0.9);
        out += line(`M${lx} ${y - top * 0.55}l${side * 5} -3.5M${lx - side * 3.5} ${y - top * 0.85}l${side * 3.5} -5`, INK, 2.6);
    }
    return out;
}

function drawMouth({ w, lips }, mood, onDark) {
    const x = 135.5;
    const fill = lips ? (onDark ? '#cf5f58' : '#b8433f') : LIPS;
    if (mood === 'sleepy') {
        return line(`M${x - w * 0.46} 139Q${x} ${lips ? 145 : 143} ${x + w * 0.46} 138`, onDark ? '#d9776b' : fill, lips ? 6 : 4);
    }
    if (mood === 'surprised') {
        const rx = 4 + w * 0.17;
        return (lips ? oval(x, 143, rx + 3, rx + 4.5, fill) : '') + oval(x, 143, rx, rx + 1.5, lips ? '#5d1717' : LIPS);
    }
    if (lips) {
        return el(`M${x - w} 135Q${x - 5} 134 ${x} 137Q${x + 5} 133 ${x + w} 134Q${x} 156 ${x - w} 135Z`, fill)
            + line(`M${x - w + 3} 137Q${x} 144 ${x + w - 3} 136`, '#6e1f1f', 2.4);
    }
    const deep = 141 + w * 0.6;
    return el(`M${x - w} 133Q${x} 139 ${x + w} 132Q${x + w - 3} ${deep} ${x} ${deep}Q${x - w + 3} ${deep - 1} ${x - w} 133Z`, fill)
        + oval(x, deep - 3, w * 0.5, 2.6, '#f0817a');
}

function drawBrow({ width, arch }, hair, mood, { x, scale }) {
    const y = mood === 'surprised' ? 81 : 88;
    const w = 9 * scale;
    return line(`M${x - w} ${y + 2}Q${x} ${y + 2 - arch} ${x + w} ${y + 1}`, hair.base, width);
}

// pose: [near arm, near hand x, y], [far arm, ...], and where a held thing sits.
const POSES = {
    idle: { near: ['M92 178Q74 206 78 232', 78, 242], far: ['M148 178Q164 206 162 230', 162, 240] },
    wave: { near: ['M92 178Q74 206 78 232', 78, 242], far: ['M148 180Q190 186 198 154', 200, 141] },
    offering: { near: ['M98 178Q124 224 184 212', 190, 211], far: ['M146 176Q172 204 192 202', 195, 201], grip: { x: 199, y: 203, tilt: 16, scale: 0.92 } },
    reaching: { near: ['M98 178Q114 224 164 208', 171, 206], far: ['M146 176Q166 200 178 192', 183, 190] },
    holding: { near: ['M98 178Q98 238 142 230', 149, 229], far: ['M146 176Q178 214 156 232', 156, 232], grip: { x: 157, y: 222, tilt: 22, scale: 0.8 } },
};
/** Where a pose holds something, in the figure's own coordinates. */
export const grip = (pose) => POSES[pose].grip ?? null;
export const POSE_IDS = Object.keys(POSES);

const TROUSERS = '#3b4058';
const SHOE = '#f6ead3';
// Two steps make a walk. Each foot is [how far forward, how far off the ground].
const STEPS = { passing: [[15, 0], [-13, 5]], stride: [[-15, 5], [14, 0]] };
function drawLegs(legs, paper) {
    if (legs === 'stand') {
        return paper(el('M86 240H114V292H86ZM127 240H155V292H127Z', TROUSERS))
            + paper(el('M82 304Q82 286 100 286Q122 288 122 304ZM123 304Q123 286 141 286Q163 288 163 304Z', SHOE));
    }
    const leg = (hip, [dx, up]) => paper(el(`M${hip - 14} 236H${hip + 14}L${hip + 14 + dx} ${292 - up}H${hip - 14 + dx}Z`, TROUSERS)
        + el(`M${hip - 18 + dx} ${304 - up}q0 -18 18 -18q22 2 22 18Z`, SHOE));
    const [near, far] = STEPS[legs];
    return leg(141, far) + leg(100, near);
}

// ------------------------------------------------------------- things to hold

const BLOOMS = [
    [-20, -40, 14, '#e8553f', '#ffd36a'], [18, -42, 14, '#fff3dc', '#eaa21d'], [0, -56, 16, '#f48fa0', '#a72c48'],
    [-4, -32, 13, '#ffd052', '#a4481c'], [26, -24, 11, '#e8553f', '#ffd36a'],
];
const bloom = ([x, y, r, petal, middle]) => dots(Array.from({ length: 6 }, (_, i) => {
    const a = (i * Math.PI) / 3;
    return [+(x + Math.cos(a) * r * 0.62).toFixed(1), +(y + Math.sin(a) * r * 0.62).toFixed(1), +(r * 0.5).toFixed(1)];
}), petal) + oval(x, y, +(r * 0.36).toFixed(1), +(r * 0.36).toFixed(1), middle);
const petal = (fill) => (paper) => paper(el('M0 -7Q7 -2 0 7Q-7 -2 0 -7Z', fill));

/** Drawn around the point where a hand grips it. */
const PROPS = {
    bouquet: (paper) => paper(el('M-26 -22Q-44 -40 -36 -56Q-20 -46 -18 -26ZM24 -26Q42 -46 40 -64Q22 -56 14 -32Z', '#3f7a4a'))
        + BLOOMS.map((b) => paper(bloom(b))).join('')
        + paper(el('M-27 -24Q0 -10 29 -22L7 32Q0 36 -6 32Z', '#cf9a62') + el('M-27 -24Q-6 -14 6 34Q0 36 -6 32Z', '#e3b680'))
        + el('M-13 6Q0 12 14 6L11 15Q0 20 -9 15Z', '#fff6e4'),
    'petal-red': petal('#e8553f'),
    'petal-pink': petal('#f48fa0'),
    'petal-gold': petal('#ffd052'),
};
export const PROP_IDS = Object.keys(PROPS);
export const PROP_BOX = { x: -60, y: -80, width: 120, height: 140 };

const lifted = (id) => (inner) => `<g filter="url(#${id}-lift)">${inner}</g>`;
const placed = ({ x, y, tilt = 0, scale = 1 }) => `translate(${x} ${y}) rotate(${tilt}) scale(${scale})`;
/** A loose prop as markup, for something in the air between two people. */
export const prop = (name, at, id = 'm') => `<g transform="${placed(at)}">${PROPS[name](lifted(id))}</g>`;
export const propPicture = (name) => {
    const id = `m${++count}`;
    const { x, y, width, height } = PROP_BOX;
    return `<svg viewBox="${x} ${y} ${width} ${height}" aria-hidden="true">${papers(id)}${PROPS[name](lifted(id))}</svg>`;
};

/** One figure as SVG markup, to go inside an <svg> that has papers() in it. */
export function figure(recipe, { mood = 'happy', pose = 'idle', legs = 'stand', holds = null, only = 'all', id = 'm' } = {}) {
    const r = complete(recipe);
    const skin = SKIN[r.skin];
    const hair = HAIR_COLOR[r.hairColor];
    const top = TOP_COLOR[r.topColor];
    const face = FACE[r.face];
    const style = HAIR[r.hair];
    const wears = (x) => r.extras.includes(x);
    const paper = lifted(id);
    const arm = ([d, x, y]) => paper(oval(x, y, 10.5, 10.5, skin.base) + line(d, top.base, 19));
    const jaw = (more) => `<g clip-path="url(#${id}-${r.face})">${el(BEARD_SHAPE, hair.base, more)}</g>`;
    const { near, far } = POSES[pose];
    const held = holds && grip(pose) ? prop(holds, grip(pose), id) : '';

    const back = (style.back?.(hair) ?? []).map(paper).join('');
    const body = arm(far)
        + drawLegs(legs, paper)
        + paper(el('M96 152C80 172 72 214 70 250Q120 262 170 250C168 214 160 172 146 152Z', top.base)
            + el('M96 152C80 172 72 214 70 250L88 253C88 214 96 178 110 152Z', '#00000012'))
        + paper(el('M100 150Q122 176 145 150L150 160Q122 186 94 160Z', COLLAR));
    const head = paper(oval(66, 110, 12, 12, skin.shade) + (wears('earrings') ? oval(62, 124, 4.6, 4.6, '#f2bf3a') : '') + el(face.d, skin.base))
        + (r.beard === 'stubble' ? jaw(' opacity=".3"') : '')
        + oval(99, 128, 10, 7, '#e8553f', ' opacity=".34"') + oval(163, 127, 8, 7, '#e8553f', ' opacity=".34"')
        + (r.beard === 'full' ? paper(jaw('')) : '')
        + (wears('freckles') ? dots([[95, 121, 1.7], [103, 124, 1.7], [111, 120, 1.7], [155, 121, 1.7], [163, 119, 1.7]], skin.shade) : '')
        + (wears('mole') ? oval(156, 138, 2.3, 2.3, INK) : '')
        + drawMouth(MOUTH[r.mouth], mood, r.beard === 'full' || r.skin === 'tone-5' || r.skin === 'tone-4')
        + (r.beard === 'moustache' ? paper(el('M110 134C116 124 130 123 137 128C143 123 156 123 162 132C153 136 143 135 137 132C129 137 118 138 110 134Z', hair.base)) : '')
        + NOSE[r.nose].draw(skin)
        + drawEye(EYES[r.eyes], EYE_COLOR[r.eyeColor], mood, NEAR, wears('lashes'))
        + drawEye(EYES[r.eyes], EYE_COLOR[r.eyeColor], mood, FAR, wears('lashes'))
        + drawBrow(BROWS[r.brows], hair, mood, NEAR) + drawBrow(BROWS[r.brows], hair, mood, FAR)
        + style.front(hair).map(paper).join('')
        + (r.glasses ? paper(line(GLASSES[r.glasses].d, COLLAR, 4.2)) : '');

    return only === 'head' ? back + head : back + body + head + held + arm(near);
}

/** The shadow and clip shapes a figure refers to. Once per <svg>, so each one stands alone. */
export const papers = (id = 'm') => `<defs><filter id="${id}-lift" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="1.2" dy="2.6" stdDeviation="1.5" flood-color="#3a1c08" flood-opacity=".34"/></filter>${
    Object.entries(FACE).map(([key, f]) => `<clipPath id="${id}-${key}"><path d="${f.d}"/></clipPath>`).join('')}</defs>`;

/** A whole <svg> of one character. crop is a viewBox, for thumbnails of one feature. */
export function portrait(recipe, { crop = '0 -14 240 334', flip = false, ...options } = {}) {
    const id = `m${++count}`;
    const drawn = figure(recipe, { ...options, id });
    return `<svg viewBox="${crop}" aria-hidden="true">${papers(id)}${flip ? `<g transform="translate(240 0) scale(-1 1)">${drawn}</g>` : drawn}</svg>`;
}

/** Two characters on the same ground, facing each other. */
export function pair(left, right, options = {}) {
    const id = `m${++count}`;
    return `<svg viewBox="0 -14 440 344" aria-hidden="true">${papers(id)}<ellipse cx="220" cy="304" rx="204" ry="17" fill="#2a211c" opacity=".12"/>${
        figure(left, { ...options, id })}<g transform="translate(440 0) scale(-1 1)">${figure(right, { ...options, id })}</g></svg>`;
}

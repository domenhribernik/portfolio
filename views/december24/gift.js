//? The gift on December 24: a knitted box that opens into a film.

import { Grid, Knit } from '../../components/december/knit.js';

const COLS = 27;
const BOW_ROWS = 7;
const LID_ROWS = 5;
const BOX_ROWS = 19;

const RED = '#b5383f';
const LID = '#cf4a4c';
const RIBBON = '#ffc145';
const FOLD = '#e8892f';
const SNOW = '#eef0fb';

const BOW = [
    '..####.........####..',
    '.#oooo##.....##oooo#.',
    '#oooooo##...##oooooo#',
    '#ooooooo##.##ooooooo#',
    '.##ooooo#####ooooo##.',
    '...###############...',
    '.....###.###.###.....',
];
const FLAKE = ['#.#', '.#.', '#.#'];

const stage = document.querySelector('.gift-stage');
const button = stage.querySelector('.gift-box');
const lid = stage.querySelector('.gift-lid');
const box = stage.querySelector('.gift-body');
const seam = stage.querySelector('.gift-seam');
const glow = stage.querySelector('.gift-glow');
const video = stage.querySelector('.gift-video');
const calm = window.matchMedia('(prefers-reduced-motion: reduce)');

const middle = (COLS - 1) / 2;

function lidGrid() {
    const grid = new Grid(BOW_ROWS + LID_ROWS, COLS);
    grid.band(BOW_ROWS, grid.rows, (r, c) => (Math.abs(c - middle) <= 2 ? RIBBON : LID));
    grid.stamp(BOW, 0, middle - 10, { '#': RIBBON, o: FOLD });
    return grid;
}

function boxGrid() {
    const grid = new Grid(BOX_ROWS, COLS);
    grid.band(0, BOX_ROWS, (r, c) => {
        if (c < 2 || c >= COLS - 2) return null;
        return Math.abs(c - middle) <= 2 ? RIBBON : RED;
    });
    for (const left of [5, COLS - 8]) {
        for (const top of [3, 12]) grid.stamp(FLAKE, top, left, SNOW);
    }
    return grid;
}

//? Same stitch size as the page around it, which day.js works out and leaves
//? on <main> as --cell.
let drawn = 0;
let yarn;
function draw() {
    const cell = parseFloat(getComputedStyle(stage).getPropertyValue('--cell'));
    if (!cell || cell === drawn) return;
    drawn = cell;
    for (const [canvas, grid] of [[lid, lidGrid()], [box, boxGrid()]]) {
        const knit = new Knit(canvas, cell);
        knit.resize(grid.rows, (COLS - 0.5) * knit.cellWidth);
        knit.paint(grid);
        yarn = knit;
    }
}

// Fires when the day is unhidden at noon as well as on a resize.
new ResizeObserver(() => {
    if (!stage.offsetWidth) return;
    draw();
    // Not before noon: the film is 8 MB and would give the game away.
    if (video.preload === 'none') video.preload = 'auto';
}).observe(stage);

const SUSPENSE = 3400;

//? Knocks from inside, a tremor that builds, then dead still just before it
//? goes: the stillness is what makes the burst land.
function suspense() {
    const shake = [{ transform: 'none', offset: 0 }];
    const knock = (at, size) => {
        shake.push(
            { transform: 'none', offset: at },
            { transform: `translateY(${-size}px) rotate(${size * 0.35}deg)`, offset: at + 0.018 },
            { transform: `translateY(0) rotate(${-size * 0.3}deg)`, offset: at + 0.04 },
            { transform: 'none', offset: at + 0.065 },
        );
    };
    knock(0.03, 6);
    knock(0.17, 9);
    knock(0.3, 13);
    const from = 0.42, to = 0.84, beats = 34;
    for (let i = 0; i <= beats; i++) {
        const t = i / beats;
        const size = 0.6 + t * t * 5;
        const side = i % 2 ? 1 : -1;
        shake.push({
            transform: `translateX(${side * size}px) rotate(${side * size * 0.45}deg)`,
            offset: from + (to - from) * t,
        });
    }
    // Holding its breath.
    shake.push(
        { transform: 'scale(1.05, 0.93)', offset: 0.89 },
        { transform: 'scale(1.06, 0.91)', offset: 1 },
    );
    const time = { duration: SUSPENSE, fill: 'forwards' };
    lid.animate([
        { transform: 'none', offset: 0 },
        { transform: 'none', offset: 0.42 },
        { transform: 'translateY(-7px)', offset: 0.84 },
        { transform: 'translateY(1px)', offset: 0.9 },
        { transform: 'translateY(1px)', offset: 1 },
    ], time);
    seam.animate([
        { opacity: 0, offset: 0 },
        { opacity: 0, offset: 0.4 },
        { opacity: 1, offset: 0.84 },
        { opacity: 0, offset: 0.9 },
        { opacity: 0, offset: 1 },
    ], time);
    glow.animate([
        { opacity: 0.35, transform: 'scale(1)', offset: 0 },
        { opacity: 0.45, transform: 'scale(1)', offset: 0.4 },
        { opacity: 1, transform: 'scale(1.35)', offset: 0.84 },
        { opacity: 0.4, transform: 'scale(0.9)', offset: 0.92 },
        { opacity: 0.4, transform: 'scale(0.9)', offset: 1 },
    ], time);
    return button.animate(shake, time).finished;
}

//? The lid goes, and loose stitches with it.
function burst() {
    button.animate([
        { transform: 'scale(1.06, 0.91)' },
        { transform: 'scale(0.96, 1.07)', offset: 0.25 },
        { transform: 'none' },
    ], { duration: 420, easing: 'ease-out', fill: 'forwards' });
    lid.animate([
        { transform: 'translateY(1px)', opacity: 1 },
        { transform: 'translate(22%, -190%) rotate(70deg)', opacity: 1, offset: 0.6 },
        { transform: 'translate(38%, -170%) rotate(130deg)', opacity: 0 },
    ], { duration: 1000, easing: 'cubic-bezier(0.1, 0.7, 0.4, 1)', fill: 'forwards' });
    seam.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 700, fill: 'forwards' });
    glow.animate([
        { opacity: 1, transform: 'scale(1)' },
        { opacity: 1, transform: 'scale(2.6)', offset: 0.3 },
        { opacity: 0, transform: 'scale(3.2)' },
    ], { duration: 1500, easing: 'ease-out', fill: 'forwards' });

    const x = stage.offsetWidth / 2;
    const y = button.offsetTop + box.offsetTop;
    for (let i = 0; i < 34; i++) {
        const stitch = yarn.sprite([RIBBON, SNOW, LID, FOLD][i % 4]);
        const piece = document.createElement('canvas');
        piece.width = stitch.width;
        piece.height = stitch.height;
        piece.getContext('2d').drawImage(stitch, 0, 0);
        piece.className = 'gift-stitch';
        piece.style.cssText = `left:${x}px;top:${y}px;width:${yarn.cellWidth}px`;
        stage.append(piece);
        const out = (Math.random() - 0.5) * 340;
        const up = 90 + Math.random() * 190;
        const spin = (Math.random() - 0.5) * 900;
        piece.animate([
            { transform: 'translate(0, 0)', opacity: 1, easing: 'cubic-bezier(0.1, 0.7, 0.5, 1)' },
            { transform: `translate(${out * 0.7}px, ${-up}px) rotate(${spin * 0.6}deg)`, opacity: 1, offset: 0.4, easing: 'cubic-bezier(0.5, 0, 0.9, 0.6)' },
            { transform: `translate(${out}px, ${120 - up * 0.3}px) rotate(${spin}deg)`, opacity: 0 },
        ], { duration: 1200 + Math.random() * 600, fill: 'forwards' }).finished.then(() => piece.remove(), () => {});
    }
}

const wait = (ms) => new Promise((done) => setTimeout(done, ms));

button.addEventListener('click', async () => {
    button.disabled = true;
    // The film starts seconds from now, but a phone only allows sound on a
    // video that was started from a tap. Starting and stopping it here counts.
    video.play().catch(() => {});
    video.pause();

    // Over the village for now, or its canvas slices off the lid and the glow.
    const day = stage.closest('.day');
    if (!calm.matches) {
        day.style.zIndex = '3';
        button.scrollIntoView({ block: 'center', behavior: 'smooth' });
        await suspense();
        burst();
        await wait(650);
        const before = stage.offsetHeight;
        video.style.opacity = '0';
        video.hidden = false;
        const room = { duration: 700, easing: 'cubic-bezier(0.4, 0, 0.2, 1)' };
        box.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 600, fill: 'forwards' });
        await stage.animate([{ height: `${before}px` }, { height: `${video.offsetHeight}px` }], room).finished;
    }
    button.hidden = true;
    video.hidden = false;
    video.style.opacity = '';
    video.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 1600, easing: 'ease-in-out' })
        .finished.then(() => { day.style.zIndex = ''; }, () => {});
    // If a browser refuses after all, the controls are there.
    video.play().catch(() => {});
    video.focus({ preventScroll: true });
    video.scrollIntoView({ block: 'center', behavior: calm.matches ? 'auto' : 'smooth' });
});

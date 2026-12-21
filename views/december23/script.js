//? December 23: four o'clock in the forest. The sky is a knitted ombre, the
//? pines stand in three depths, and a fox is out.

import { startDay } from '../../components/december/day.js';
import { noise } from '../../components/december/motifs.js';

const SKY = ['#2f3a69', '#54497f', '#83537f', '#b45f73', '#e58d79', '#f8c79a'];
const SNOW = '#f0f3f4';
const SHADOW = '#c4d3de';
const FAR = '#7d6590';
const MID = '#2f5d68';
const NEAR = '#12363d';
const SUN = '#fff0c9';

const FOX = [
    '.........o...o..',
    '.........oo.oo..',
    '.........ooooo..',
    '.........obobo..',
    'oo.......wooow..',
    'ooo.....oowkw...',
    'wooo...oooow....',
    '.woooooooow.....',
    '..ooooooooo.....',
    '...oooooooo.....',
    '...oo.oo.oo.....',
    '...kk.kk.kk.....',
];
const FOX_INK = { o: '#e2672b', w: '#fdf6ec', b: '#2a1a1c', k: '#2a1a1c' };

//? An ombre as it is knitted: whole rows of the next yarn, coming more often.
//? It stays dark for most of the way down, so the pale type reads on it.
function sky(r, height) {
    const at = Math.min(0.999, Math.max(0, r / height) ** 1.9) * (SKY.length - 1);
    const i = Math.floor(at);
    return SKY[at - i > [0.3, 0.75, 0.45, 0.9][r % 4] ? i + 1 : i];
}

//? A pine `tall` rows high with its foot on row `foot`.
function pine(grid, foot, middle, tall, color, snowy) {
    const tier = 7;
    for (let r = 0; r < tall; r++) {
        const step = r % tier;
        const half = Math.floor(r / tier) * 2 + Math.floor(step * 0.75);
        for (let c = -half; c <= half; c++) {
            const edge = Math.abs(c) === half;
            const laden = snowy && step > 2 && step < 6 && edge && half > 1;
            grid.set(foot - tall + r, middle + c, laden || (snowy && r === 0) ? SNOW : color);
        }
    }
    grid.set(foot, middle, color);
}

function drift(c, seed) {
    return Math.round(Math.sin(c / 11 + seed) * 1.6 + Math.sin(c / 5.3 + seed * 2) * 0.8);
}

function forest(grid, floor) {
    const middle = (grid.cols - 1) / 2;
    const row = (every, foot, tall, spread, color, snowy, seed, gap) => {
        for (let i = -Math.ceil(middle / every) - 1; i <= Math.ceil(middle / every) + 1; i++) {
            const c = Math.round(middle + (i + 0.5) * every + (noise(i, seed) - 0.5) * every * 0.5);
            if (gap && Math.abs(c - middle) < gap) continue;
            pine(grid, foot, c, tall + Math.floor(noise(i, seed + 1) * spread), color, snowy);
        }
    };
    row(7, floor, 15, 8, FAR, false, 5);
    row(12, floor + 1, 17, 9, MID, false, 9);
    row(21, floor + 3, 22, 8, NEAR, true, 14, 12);
}

startDay({
    face: 'normal 700 SIZE "Barlow Condensed"',
    ink: { big: '#fff3df', small: '#fff3df' },
    ground: SNOW,
    lining: ['#e2672b', '#fff3df'],
    top: 4,
    tall: 25,
    motif: 28,
    hemRows: 22,
    scene(grid, { floor, tick, clear }) {
        const horizon = floor - 4;
        grid.band(0, grid.rows, (r) => sky(r, horizon));

        // A low sun, sitting in the trees.
        const sunC = Math.round((grid.cols - 1) / 2 + Math.min(grid.cols * 0.2, 26));
        for (let r = -9; r <= 9; r++) {
            for (let c = -7; c <= 7; c++) {
                if ((c / 7.3) ** 2 + (r / 8.9) ** 2 <= 1) grid.set(floor - 17 + r, sunC + c, SUN);
            }
        }

        forest(grid, floor);
        for (let c = 0; c < grid.cols; c++) {
            const edge = floor + drift(c, 1);
            for (let r = edge; r < grid.rows; r++) grid.set(r, c, SNOW);
            if ((c * 7) % 5 < 2) grid.set(edge + 3, c, SHADOW);
        }
        for (let i = 0; i < grid.cols * 0.55; i++) {
            const fall = Math.floor(tick / (2 + Math.floor(noise(i, 3) * 3)));
            const r = Math.floor(noise(i, 1) * floor + fall) % floor;
            const c = Math.floor(noise(i, 2) * grid.cols - r / 6 + grid.cols) % grid.cols;
            if (clear(r, c)) grid.set(r, c, SNOW);
        }
        grid.stamp(FOX, floor - 9, (grid.cols - 1) / 2 - 8, FOX_INK);
    },
    hem(grid) {
        grid.band(0, grid.rows, SNOW);
        const middle = (grid.cols - 1) / 2;
        for (let i = -20; i <= 20; i++) pine(grid, 20, middle + i * 9, i % 2 ? 11 : 17, i % 2 ? MID : NEAR, false);
        grid.band(20, 22, NEAR);
    },
});

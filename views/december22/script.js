//? December 22: first frost. A cobalt and white yoke of Selbu stars coming up
//? to meet the snow.

import { startDay } from '../../components/december/day.js';
import { noise, star } from '../../components/december/motifs.js';

const ICE = '#cfe3f1';
const COBALT = '#1f4fa8';
const DEEP = '#173a80';
const WHITE = '#fbfdff';
const SKY = '#8fbbe0';

const BIG_STAR = star(8);
const SMALL_STAR = star(4);

//? Repeat a bitmap across the whole width, one copy dead centre.
function across(grid, bitmap, top, every, ink, shift = 0) {
    const middle = (grid.cols - 1) / 2 + shift;
    const half = (bitmap[0].length - 1) / 2;
    const reach = Math.ceil(grid.cols / every);
    for (let i = -reach; i <= reach; i++) grid.stamp(bitmap, top, middle + i * every - half, ink);
}

const PEAK = ['...#...', '..###..', '.#####.', '#######'];
const DOT = ['.#.', '###', '.#.'];

startDay({
    face: 'normal 900 SIZE "Archivo"',
    ink: { big: COBALT, small: DEEP },
    ground: COBALT,
    lining: ['#d63d2e', WHITE],
    top: 4,
    tall: 22,
    motif: 32,
    hemRows: 12,
    scene(grid, { floor, tick, clear }) {
        grid.band(0, grid.rows, ICE);

        const yoke = floor - 26;
        // Snow: each flake drops a stitch at a time and drifts as it goes.
        for (let i = 0; i < grid.cols * 0.9; i++) {
            const fall = Math.floor(tick / (2 + Math.floor(noise(i, 3) * 3)));
            const r = Math.floor(noise(i, 1) * yoke + fall) % yoke;
            const c = Math.floor(noise(i, 2) * grid.cols + Math.sin((r + i) / 5) * 2);
            if (clear(r, c)) grid.set(r, c, WHITE);
        }

        across(grid, DOT, yoke - 6, 8, SKY, 4);
        across(grid, PEAK, yoke - 3, 8, COBALT);
        grid.band(yoke + 1, grid.rows, COBALT);
        for (let c = 0; c < grid.cols; c++) {
            const k = Math.abs(c - (grid.cols - 1) / 2);
            if (k % 4 === 0) grid.set(yoke + 1, c, SKY);
            if (k % 2 === 0) { grid.set(yoke + 3, c, WHITE); grid.set(yoke + 23, c, WHITE); }
            if (k % 4 === 2) grid.set(yoke + 25, c, SKY);
        }
        across(grid, BIG_STAR, yoke + 5, 28, WHITE);
        across(grid, SMALL_STAR, yoke + 9, 28, SKY, 14);
        across(grid, ['#'], yoke + 6, 28, WHITE, 14);
        across(grid, ['#'], yoke + 20, 28, WHITE, 14);
    },
    hem(grid) {
        grid.band(0, 12, COBALT);
        across(grid, PEAK, 1, 8, ICE);
        grid.band(5, 12, ICE);
        across(grid, DOT, 7, 8, COBALT);
    },
});

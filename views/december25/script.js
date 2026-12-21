//? December 25: the Christmas jumper itself. Fairy lights at the neck, a tree
//? with baubles, reindeer either side.

import { startDay } from '../../components/december/day.js';
import { noise, star } from '../../components/december/motifs.js';

const RED = '#b3131f';
const WINE = '#7f0c1b';
const CREAM = '#fff3dc';
const GREEN = '#11603f';
const PINE = '#0b4630';
const BARK = '#5c2412';
const GOLD = '#f7b733';
const PINK = '#ff8f8a';
const SKY = '#7cc6d6';
const BULBS = [GOLD, CREAM, PINK, SKY];

const DEER = [
    '#..#..#..#.......',
    '#..#..#..#.......',
    '##.#..#.##.......',
    '.#######.........',
    '...###...........',
    '..#####..........',
    '######...........',
    'n#####...........',
    '...###...........',
    '...####.......#..',
    '...############..',
    '...############..',
    '...###########...',
    '....##########...',
    '....##.....###...',
    '....##.....##.#..',
    '....#.#....#..#..',
    '....#.#....#..#..',
    '....#.#....#..#..',
    '....#.#....#..#..',
];
const flip = (bitmap) => bitmap.map((row) => [...row].reverse().join(''));
const DEER_RIGHT = flip(DEER);
const HEART = ['.##.##.', '#######', '#######', '.#####.', '..###..', '...#...'];

function tree(grid, foot, middle, tick) {
    const tall = 24;
    for (let r = 0; r < tall; r++) {
        const tier = Math.floor(r / 6);
        const half = tier * 2 + Math.floor((r % 6) * 0.9);
        for (let c = -half; c <= half; c++) {
            const bauble = (r % 6 === 3 && Math.abs(c) % 4 === (tier % 2) * 2) || (r % 6 === 5 && Math.abs(c) === half);
            const bulb = BULBS[(Math.floor(Math.abs(c) / 2) + (c < 0 ? 1 : 0) + tier + Math.floor(tick / 5)) % BULBS.length];
            grid.set(foot - tall + r - 2, middle + c, bauble && r > 2 ? bulb : r % 6 === 5 ? PINE : GREEN);
        }
    }
    for (let r = 0; r < 3; r++) for (let c = -1; c <= 1; c++) grid.set(foot - 2 + r, middle + c, BARK);
    grid.stamp(['..#..', '.###.', '#####', '.###.', '..#..'], foot - tall - 5, middle - 2, GOLD);
}

//? Lights strung in swags along the top edge.
function lights(grid, tick, clear) {
    const middle = (grid.cols - 1) / 2;
    const swag = 20;
    for (let c = 0; c < grid.cols; c++) {
        const at = (((c - middle) % swag) + swag) % swag;
        const r = Math.round(3 * (1 - ((at - swag / 2) / (swag / 2)) ** 2));
        grid.set(r, c, PINE);
        if (at % 5 === 2) {
            const i = Math.floor((c - middle) / 5);
            const on = noise(i, Math.floor((tick + i * 3) / 9)) > 0.25;
            const color = on ? BULBS[((i % 4) + 4) % 4] : WINE;
            for (const [dr, dc] of [[1, 0], [2, 0], [2, 1], [1, 1]]) {
                if (clear(r + dr, c + dc)) grid.set(r + dr, c + dc, color);
            }
        }
    }
}

startDay({
    face: 'normal 800 SIZE "Bricolage Grotesque"',
    ink: { big: CREAM, small: GOLD },
    ground: RED,
    lining: [GREEN, CREAM],
    top: 9,
    tall: 22,
    motif: 35,
    hemRows: 15,
    scene(grid, { floor, tick, clear }) {
        const middle = (grid.cols - 1) / 2;
        grid.band(0, grid.rows, RED);

        // "Lice": the single stitches that fill the plain part of a jumper.
        for (let r = 8; r < floor - 31; r += 4) {
            for (let c = 0; c < grid.cols; c++) {
                if ((c - middle + (r % 8 ? 3 : 0) + 600) % 6 === 0 && clear(r, c)) grid.set(r, c, PINK);
            }
        }
        lights(grid, tick, clear);

        tree(grid, floor - 1, middle, tick);
        const ink = { '#': CREAM, n: GOLD };
        for (let i = 0; i * 44 < middle + 20; i++) {
            const out = 12 + i * 44;
            grid.stamp(DEER_RIGHT, floor - 20, middle - out - 16 + 3, ink);
            grid.stamp(DEER, floor - 20, middle + out - 3, ink);
            tree(grid, floor - 1, middle - out - 33, tick);
            tree(grid, floor - 1, middle + out + 33, tick);
        }

        for (let c = 0; c < grid.cols; c++) {
            const k = Math.abs(c - middle);
            grid.set(floor, c, CREAM);
            grid.set(floor + 1, c, k % 2 ? CREAM : GREEN);
            grid.set(floor + 2, c, GREEN);
            grid.set(floor + 3, c, k % 4 === 0 ? GOLD : GREEN);
            grid.set(floor + 4, c, k % 2 ? RED : GREEN);
        }
    },
    hem(grid) {
        const middle = (grid.cols - 1) / 2;
        grid.band(0, 15, RED);
        grid.band(2, 13, GREEN);
        const small = star(4);
        for (let i = -12; i <= 12; i++) {
            grid.stamp(small, 3, middle + i * 20 - 4, CREAM);
            grid.stamp(HEART, 5, middle + i * 20 + 7, PINK);
        }
        for (let c = 0; c < grid.cols; c++) if ((c - middle) % 2 === 0) { grid.set(1, c, CREAM); grid.set(13, c, CREAM); }
    },
});

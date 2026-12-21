//? December 24: the village on Christmas Eve. One star, and windows that light
//? up house by house while you wait.

import { startDay } from '../../components/december/day.js';
import { noise, star } from '../../components/december/motifs.js';

const NIGHT = '#1c1b4b';
const DUSK = '#2a2a68';
const AMBER = '#ffc145';
const GLOW = '#ff9d3c';
const DARK = '#12113a';
const SNOW = '#eef0fb';
const BLUE = '#b9c0ea';
const WALLS = ['#7a3b5e', '#4a4691', '#a34f4f', '#35608c'];

const GUIDING = star(6);

function house(grid, floor, left, i, tick) {
    const wide = 11 + Math.floor(noise(i, 21) * 3) * 2;
    const tall = 9 + Math.floor(noise(i, 22) * 3) * 4;
    const wall = WALLS[((i % 4) + 4) % 4];
    const roof = (wide + 1) / 2;
    for (let r = 0; r < tall; r++) {
        for (let c = 0; c < wide; c++) grid.set(floor - r, left + c, wall);
    }
    for (let r = 0; r <= roof; r++) {
        const y = floor - tall - r + 1;
        for (let c = r - 1; c <= wide - r; c++) {
            const snow = c <= r || c >= wide - r - 1;
            grid.set(y, left + c, snow ? SNOW : wall);
        }
    }
    // Chimney side windows, then a door.
    for (let y = floor - tall + 3, floorNo = 0; y < floor - 3; y += 4, floorNo++) {
        for (let c = 2, n = 0; c < wide - 2; c += 4, n++) {
            const wake = noise(i * 31 + floorNo, n) * 90;
            const lit = tick > wake || noise(i + n, floorNo) > 0.55;
            // A lit window flickers now and then, the way a candle does.
            const flicker = noise(i * 7 + n + floorNo * 3, Math.floor(tick / 4)) > 0.9;
            const ink = lit ? (flicker ? GLOW : AMBER) : DARK;
            grid.stamp(['###', '###'], y, left + c, ink);
        }
    }
    const door = left + (wide - 1) / 2;
    for (let r = 0; r < 3; r++) for (let c = -1; c <= 1; c++) grid.set(floor - r, door + c, DARK);
    return wide;
}

function church(grid, floor, middle, tick) {
    for (let r = 0; r < 21; r++) for (let c = -4; c <= 4; c++) grid.set(floor - r, middle + c, '#d9d3ee');
    for (let r = 0; r < 13; r++) {
        const half = Math.max(0, Math.round(5 - r * 0.42));
        for (let c = -half; c <= half; c++) grid.set(floor - 21 - r, middle + c, Math.abs(c) === half ? SNOW : '#5c4a8a');
    }
    grid.stamp(['.#.', '###', '###', '###'], floor - 18, middle - 1, tick % 24 < 21 ? AMBER : GLOW);
    grid.stamp(['.#.', '###', '###'], floor - 10, middle - 1, AMBER);
    grid.stamp(['.###.', '#####', '#####', '#####'], floor - 3, middle - 2, DARK);
}

startDay({
    face: 'normal 600 SIZE "Grenze Gotisch"',
    ink: { big: AMBER, small: SNOW },
    ground: NIGHT,
    lining: [AMBER, '#a8432f'],
    top: 4,
    tall: 25,
    motif: 34,
    hemRows: 14,
    scene(grid, { floor, tick, open, clear }) {
        grid.band(0, grid.rows, NIGHT);
        const middle = (grid.cols - 1) / 2;

        for (let i = 0; i < grid.cols * 1.1; i++) {
            const r = Math.floor(noise(i, 1) * (floor - 20));
            const c = Math.floor(noise(i, 2) * grid.cols);
            const twinkle = Math.sin(tick / 6 + noise(i, 4) * 40);
            if (clear(r, c)) grid.set(r, c, twinkle > 0.5 ? SNOW : twinkle > -0.6 ? BLUE : '#5a5aa6');
        }

        // The hill behind.
        for (let c = 0; c < grid.cols; c++) {
            const top = floor - 13 - Math.round(Math.sin(c / 14 + 1) * 4 + Math.sin(c / 6) * 1.2);
            for (let r = top; r < floor; r++) grid.set(r, c, r === top ? '#4a4c96' : DUSK);
        }

        const tower = Math.round(middle + Math.min(12, grid.cols * 0.2));
        church(grid, floor, tower, tick);
        for (let left = tower + 6, i = 1; left < grid.cols; i++) left += house(grid, floor, left, i, open ? 999 : tick) + 1;
        for (let right = tower - 6, i = -1; right > 0; i--) {
            const wide = 11 + Math.floor(noise(i, 21) * 3) * 2;
            house(grid, floor, right - wide + 1, i, open ? 999 : tick);
            right -= wide + 1;
        }

        for (let c = 0; c < grid.cols; c++) {
            const lift = Math.round(Math.sin(c / 9) * 0.8);
            for (let r = floor + 1 + lift; r < grid.rows; r++) grid.set(r, c, SNOW);
        }

        // One guiding star, wherever the sky beside the number has room.
        if (grid.cols > 70) grid.stamp(GUIDING, 8, tower + 20, AMBER);

        if (open) {
            for (let c = 0; c < grid.cols; c++) {
                const lip = floor + 3 + Math.round(Math.sin(c / 7) * 0.9);
                for (let r = lip; r < grid.rows; r++) grid.set(r, c, NIGHT);
            }
        }
    },
    hem(grid) {
        grid.band(0, 14, NIGHT);
        const middle = (grid.cols - 1) / 2;
        const small = star(4);
        for (let i = -12; i <= 12; i++) {
            grid.stamp(small, 1, middle + i * 16 - 4, AMBER);
            grid.set(5, middle + i * 16 + 8, BLUE);
        }
    },
});

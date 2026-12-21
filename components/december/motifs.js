//? Stitch patterns shared by the December pages. A bitmap is an array of
//? strings; "." and " " are empty, any other character is a stitch.

//? Only the letters the countdown words use.
export const LETTERS = {
    A: ['.#.', '#.#', '###', '#.#', '#.#'], C: ['.##', '#..', '#..', '#..', '.##'],
    D: ['##.', '#.#', '#.#', '#.#', '##.'], E: ['###', '#..', '##.', '#..', '###'],
    H: ['#.#', '#.#', '###', '#.#', '#.#'], I: ['###', '.#.', '.#.', '.#.', '###'],
    M: ['#...#', '##.##', '#.#.#', '#...#', '#...#'],
    N: ['#...#', '##..#', '#.#.#', '#..##', '#...#'],
    O: ['.##.', '#..#', '#..#', '#..#', '.##.'], R: ['###.', '#..#', '###.', '#.#.', '#..#'],
    S: ['.##', '#..', '.#.', '..#', '##.'], T: ['###', '.#.', '.#.', '.#.', '.#.'],
    U: ['#.#', '#.#', '#.#', '#.#', '###'], Y: ['#.#', '#.#', '.#.', '.#.', '.#.'],
};

//? Nine rows with double-thick crossbars: at seven, an 8 knits up as a 0.
export const DIGITS = {
    0: ['.###.', '##.##', '##.##', '##.##', '##.##', '##.##', '##.##', '##.##', '.###.'],
    1: ['..##.', '.###.', '####.', '..##.', '..##.', '..##.', '..##.', '..##.', '#####'],
    2: ['.###.', '##.##', '...##', '...##', '..##.', '.##..', '##...', '#####', '#####'],
    3: ['####.', '...##', '...##', '.###.', '.###.', '...##', '...##', '...##', '####.'],
    4: ['##.##', '##.##', '##.##', '##.##', '#####', '#####', '...##', '...##', '...##'],
    5: ['#####', '##...', '##...', '####.', '#####', '...##', '...##', '##.##', '.###.'],
    6: ['.###.', '##...', '##...', '####.', '#####', '##.##', '##.##', '##.##', '.###.'],
    7: ['#####', '#####', '...##', '...##', '..##.', '..##.', '.##..', '.##..', '.##..'],
    8: ['.###.', '##.##', '##.##', '.###.', '.###.', '##.##', '##.##', '##.##', '.###.'],
    9: ['.###.', '##.##', '##.##', '##.##', '#####', '.####', '...##', '...##', '.###.'],
};

//? Set a word or a number in one of the alphabets above, as a single bitmap.
export function setType(text, alphabet) {
    const glyphs = [...text].map((char) => alphabet[char]);
    return glyphs[0].map((_, row) => glyphs.map((glyph) => glyph[row]).join('.'));
}

//? The eight-petalled Selbu star, (2n + 1) stitches square. n must be even.
export function star(n) {
    const half = n / 2;
    const petal = (r, c) => (r < half ? c >= half && c <= half + r && c < n : c > r && c < n);
    const rows = [];
    for (let y = 0; y <= 2 * n; y++) {
        let row = '';
        for (let x = 0; x <= 2 * n; x++) {
            const r = y <= n ? y : 2 * n - y;
            const c = x <= n ? x : 2 * n - x;
            row += petal(r, c) || petal(c, r) ? '#' : '.';
        }
        rows.push(row);
    }
    return rows;
}

//? A stable pseudo-random number in [0, 1) for a pair of integers, so scenes
//? can be redrawn every tick without anything jumping about.
export function noise(a, b = 0) {
    const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
    return x - Math.floor(x);
}

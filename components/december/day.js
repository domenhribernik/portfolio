//? One December page: a knitted countdown until noon, then the knitting rolls
//? up like a blanket and the day's list is underneath. The page supplies its scene.

import { Grid, Knit, ROW_RATIO, knitDigits } from './knit.js';
import { Roll } from './roll.js';
import { DIGITS, LETTERS, setType } from './motifs.js';
import { isSameDay, opensAt, timeLeft } from './logic.js';

const TICK = 160;            // the scene moves one stitch at a time
const ROLL_UP = 3400;
const NARROWEST = 47;        // stitches across a phone

const smooth = (t) => t * t * t * (t * (t * 6 - 15) + 10);

const calm = window.matchMedia('(prefers-reduced-motion: reduce)');

//? face    CSS font for the big number, with SIZE where the size goes
//? ink     { big, small } stitch colours for the number and the words
//? ground  colour of the plain knitting the list sits on
//? lining  [base, fleck] colours of the back of the knitting, seen as it
//?         rolls up. Must stand out from everything in the scene's ground.
//? tall    rows of the big number
//? top     plain rows above the big number
//? motif   rows the scene needs between the number and the floor
//? scene   (grid, { floor, tick, open, clear }) draws everything but the type.
//?         `floor` is the first row of the ground at the bottom; clear(r, c)
//?         is false next to type, where loose stitches must not land.
//? hem     (grid) draws the strip that closes the page; `hemRows` tall
export async function startDay(page) {
    const main = document.querySelector('main');
    const stage = main.querySelector('.stage');
    const label = main.querySelector('.label');
    const plan = main.querySelector('.day');
    const spoken = main.querySelector('.spoken');
    const canvas = main.querySelector('.knit');
    const hem = main.querySelector('.hem');

    const scheduled = main.dataset.opens;
    const target = opensAt(location.search, Date.parse(scheduled), Date.now());
    const dayNumber = String(Number(scheduled.slice(8, 10)));

    let open = Date.now() >= target;
    let knit, digits, tick = 0, animating = false;

    const fontReady = document.fonts.load(page.face.replace('SIZE', '40px'), '0123456789');
    await Promise.race([fontReady, new Promise((done) => setTimeout(done, 2500))]).catch(() => {});

    // --------------------------------------------------------------- type

    function typeset(isOpen) {
        const lines = [];
        const big = (text) => setType(text, digits);
        if (isOpen) {
            lines.push([big(dayNumber), page.ink.big, 3], [setType('DEC', LETTERS), page.ink.small, 0]);
        } else {
            const left = timeLeft(target, Date.now());
            lines.push([big(String(left.lead.value)), page.ink.big, 3], [setType(left.lead.word, LETTERS), page.ink.small, 4]);
            if (left.rest.length) {
                const row = (cells) => cells.reduce((a, b) => a.map((line, i) => `${line}....${b[i]}`));
                lines.push(
                    [row(left.rest.map((unit) => setType(unit.digits, DIGITS))), page.ink.big, 2],
                    [row(left.rest.map((unit) => centre(setType(unit.word, LETTERS), 11))), page.ink.small, 0],
                );
            }
            spoken.textContent = `${left.spoken} left.`;
        }
        return lines;
    }

    function centre(bitmap, width) {
        const before = Math.floor((width - bitmap[0].length) / 2);
        return bitmap.map((row) => ('.'.repeat(before) + row).padEnd(width, '.'));
    }

    // -------------------------------------------------------------- scene

    const typeRows = page.tall + 3 + 5 + 4 + 9 + 2 + 5;
    const openRows = () => page.top + page.tall + 3 + 5 + 4 + page.motif + 5;

    function build(isOpen) {
        const rows = isOpen ? openRows() : knit.rows;
        const grid = new Grid(rows, knit.cols);
        const floor = isOpen ? rows - 5 : rows - Math.ceil(label.offsetHeight / knit.rowHeight) - 7;

        const type = [];
        const near = new Set();
        // The block is centred in the sky once, for its fullest form, so it
        // does not hop about when a unit drops off.
        const spare = floor - page.motif - typeRows - page.top;
        let top = page.top + (isOpen ? 0 : Math.max(0, Math.floor(spare / 2)));
        for (const [bitmap, color, gap] of typeset(isOpen)) {
            const left = Math.floor((grid.cols - bitmap[0].length) / 2);
            type.push([bitmap, top, left, color]);
            bitmap.forEach((row, r) => {
                for (let c = 0; c < row.length; c++) {
                    if (row[c] !== '#') continue;
                    for (let dr = -2; dr <= 2; dr++) {
                        for (let dc = -2; dc <= 2; dc++) near.add((top + r + dr) * 1000 + left + c + dc);
                    }
                }
            });
            top += bitmap.length + gap;
        }

        page.scene(grid, { floor, tick, open: isOpen, clear: (r, c) => !near.has(r * 1000 + c) });
        type.forEach((line) => grid.stamp(...line));
        return grid;
    }

    // ------------------------------------------------------------- layout

    function layout() {
        const width = document.documentElement.clientWidth;
        const height = measureScreen();
        // Small enough that number, scene and label all fit one screen.
        const rowsNeeded = page.top + typeRows + 2 + page.motif + 8;
        const cell = Math.min(width / NARROWEST, (height - label.offsetHeight) / rowsNeeded / ROW_RATIO, 18);
        knit = new Knit(canvas, cell);
        digits = knitDigits(page.face, page.tall, 18);
        main.style.setProperty('--row', `${knit.rowHeight}px`);
        main.style.setProperty('--cell', `${knit.cellWidth}px`);

        const tile = knit.tile(page.ground);
        main.style.setProperty('--knit', tile.image);
        main.style.setProperty('--knit-size', tile.size);

        knit.resize(open ? openRows() : Math.ceil(height / knit.rowHeight), width);
        main.style.setProperty('--knit-x', canvas.style.left);
        stage.style.height = open ? canvas.style.height : '';
        knit.paint(build(open));

        const strip = new Knit(hem, cell);
        strip.resize(page.hemRows, width);
        const grid = new Grid(page.hemRows, strip.cols);
        page.hem(grid);
        strip.paint(grid);
    }

    //? 100svh, not innerHeight: a phone's address bar sliding away while the
    //? list scrolls must not re-knit the page.
    function measureScreen() {
        const ruler = document.createElement('div');
        ruler.style.cssText = 'position:absolute;visibility:hidden;height:100vh;height:100svh';
        document.body.append(ruler);
        const height = ruler.offsetHeight;
        ruler.remove();
        return height;
    }

    let size = '';
    function onResize() {
        const now = `${document.documentElement.clientWidth}x${measureScreen()}`;
        if (now === size || animating) return;
        size = now;
        layout();
    }

    // --------------------------------------------------------------- open

    function showPlan() {
        main.classList.replace('is-locked', 'is-open');
        plan.hidden = false;
    }

    //? The finished countdown becomes a loose sheet over the opened page, then
    //? rolls up off it. The sheet and its contents move in opposite directions
    //? so the visible part shrinks without anything being laid out again.
    function rollUp() {
        animating = true;
        knit.paint(build(false));
        const height = stage.offsetHeight;

        const sheet = document.createElement('div');
        const inner = document.createElement('div');
        const old = document.createElement('canvas');
        const tag = label.cloneNode(true);
        sheet.className = 'sheet';
        sheet.setAttribute('aria-hidden', 'true');
        sheet.style.height = inner.style.height = `${height}px`;
        old.width = canvas.width;
        old.height = canvas.height;
        old.style.cssText = canvas.style.cssText;
        old.getContext('2d').drawImage(canvas, 0, 0);
        inner.append(old, tag);
        sheet.append(inner);
        main.append(sheet);

        open = true;
        showPlan();
        spoken.textContent = '';
        main.querySelector('.announce').textContent = `${document.title} is open.`;
        layout();

        const finish = () => {
            sheet.remove();
            animating = false;
            size = '';
            onResize();
        };
        if (calm.matches) {
            sheet.animate([{ opacity: 1 }, { opacity: 0 }], 600).finished.then(finish, finish);
            return;
        }

        const roll = new Roll(knit, page.lining, height);
        roll.canvas.style.left = canvas.style.left;
        main.append(roll.canvas);
        const end = -roll.reach;
        const place = (edge) => {
            sheet.style.transform = `translateY(${edge - height}px)`;
            inner.style.transform = `translateY(${height - edge}px)`;
            roll.draw(edge, height - edge);
        };
        place(height + roll.reach);

        let start = 0;
        const frame = (now) => {
            start ||= now;
            const t = Math.min(1, (now - start) / ROLL_UP);
            // A curl at the bottom edge, a held breath, then all the way up.
            const curl = smooth(Math.min(1, t / 0.2)) * 0.16;
            const pull = smooth(Math.max(0, (t - 0.28) / 0.72)) * 0.84;
            const from = height + roll.reach;
            place(from + (end - from) * (curl + pull));
            if (t < 1) { requestAnimationFrame(frame); return; }
            roll.canvas.remove();
            finish();
        };
        requestAnimationFrame(frame);
    }

    // --------------------------------------------------------------- run

    if (isSameDay(scheduled, Date.now())) {
        label.querySelectorAll('[data-today]').forEach((el) => { el.textContent = el.dataset.today; });
    }
    if (open) showPlan();
    onResize();
    main.classList.add('is-ready');
    window.addEventListener('resize', onResize);

    // One clock for everything. Counting is always against the real time, so a
    // phone that slept through noon opens the moment it wakes.
    let shownSecond = 0;
    setInterval(() => {
        if (animating || document.hidden) return;
        if (!open && Date.now() >= target) { rollUp(); return; }
        const second = Math.ceil((target - Date.now()) / 1000);
        if (!calm.matches) tick++;
        else if (open || second === shownSecond) return;
        shownSecond = second;
        if (open && window.scrollY > canvas.offsetHeight) return;
        knit.paint(build(open));
    }, TICK);
}

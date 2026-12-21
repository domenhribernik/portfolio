//? Draws a grid of colours as knitted stitches on a canvas.
//?
//? Each stitch is a V made of two slanted legs. The legs of neighbouring rows
//? tile exactly (they are parallelograms), so a few stitches can be redrawn
//? without repainting the whole canvas.

export const ROW_RATIO = 0.82;     // a knitted stitch is wider than it is tall
const SLANT = 0.8;                 // how far a V drops, in row heights

//? Dark yarn takes deep creases; on white the same creases read as dirt, and
//? the list has to stay legible on top of them.
function crease(hex) {
    const n = parseInt(hex.slice(1), 16);
    const light = ((n >> 16) * 0.3 + ((n >> 8) & 255) * 0.59 + (n & 255) * 0.11) / 255;
    return light > 0.85 ? 0.4 : 1;
}

function shade(hex, amount) {
    const n = parseInt(hex.slice(1), 16);
    const to = amount < 0 ? 0 : 255;
    const mix = (v) => Math.round(v + (to - v) * Math.abs(amount));
    return `rgb(${mix(n >> 16)},${mix((n >> 8) & 255)},${mix(n & 255)})`;
}

export class Grid {
    constructor(rows, cols) {
        this.rows = rows;
        this.cols = cols;
        this.cells = new Array(rows * cols).fill(null);
    }
    get(r, c) {
        return r < 0 || c < 0 || r >= this.rows || c >= this.cols ? null : this.cells[r * this.cols + c];
    }
    set(r, c, color) {
        if (r >= 0 && c >= 0 && r < this.rows && c < this.cols) this.cells[r * this.cols + c] = color;
    }
    band(from, to, color) {
        for (let r = from; r < to; r++) {
            for (let c = 0; c < this.cols; c++) this.set(r, c, typeof color === 'function' ? color(r, c) : color);
        }
    }
    //? `ink` is one colour, or a map from bitmap character to colour.
    stamp(bitmap, top, left, ink) {
        bitmap.forEach((row, r) => {
            for (let c = 0; c < row.length; c++) {
                const char = row[c];
                if (char === '.' || char === ' ') continue;
                const color = typeof ink === 'string' ? ink : ink[char];
                if (color) this.set(top + r, left + c, color);
            }
        });
    }
}

export class Knit {
    //? `cell` is the stitch width in CSS pixels.
    constructor(canvas, cell) {
        this.canvas = canvas;
        this.ctx = canvas.getContext('2d');
        this.dpr = Math.min(window.devicePixelRatio || 1, 3);
        // Even and whole in device pixels, so no stitch lands between two. Down,
        // never up: rounding up would push the scene into the number.
        this.w = Math.max(4, Math.floor((cell * this.dpr) / 2) * 2);
        this.h = Math.round(this.w * ROW_RATIO);
        this.drop = Math.round(this.h * SLANT);
        this.sprites = new Map();
    }
    get cellWidth() { return this.w / this.dpr; }
    get rowHeight() { return this.h / this.dpr; }

    //? Odd column count, so there is a true middle stitch to centre things on.
    colsFor(width) {
        const cols = Math.ceil(width / this.cellWidth);
        return cols % 2 ? cols : cols + 1;
    }

    resize(rows, width) {
        this.rows = rows;
        this.cols = this.colsFor(width);
        this.canvas.width = this.cols * this.w;
        this.canvas.height = rows * this.h;
        this.canvas.style.width = `${this.canvas.width / this.dpr}px`;
        this.canvas.style.height = `${this.canvas.height / this.dpr}px`;
        this.canvas.style.left = `${(width - this.canvas.width / this.dpr) / 2}px`;
        this.shown = new Array(rows * this.cols).fill(null);
    }

    leg(ctx, side, spread) {
        const { w, h, drop } = this;
        const x0 = side ? w + spread : -spread;
        const x1 = w / 2 + (side ? -spread : spread);
        ctx.beginPath();
        ctx.moveTo(x0, -spread);
        ctx.lineTo(x1, drop - spread);
        ctx.lineTo(x1, drop + h + spread);
        ctx.lineTo(x0, h + spread);
        ctx.closePath();
    }

    sprite(color) {
        let sprite = this.sprites.get(color);
        if (sprite) return sprite;
        const { w, h, drop } = this;
        sprite = document.createElement('canvas');
        sprite.width = w;
        sprite.height = h + drop + 1;
        const ctx = sprite.getContext('2d');
        const deep = crease(color);
        for (const side of [0, 1]) {
            ctx.fillStyle = shade(color, -0.3 * deep);
            this.leg(ctx, side, 0.5);
            ctx.fill();
            // The strand itself: fat in the middle, tucked in at both ends.
            const outer = side ? w * 0.95 : w * 0.05;
            const inner = side ? w * 0.53 : w * 0.47;
            const strand = ctx.createLinearGradient(outer, 0, inner, 0);
            strand.addColorStop(0, shade(color, -0.07 * deep));
            strand.addColorStop(0.45, shade(color, 0.07));
            strand.addColorStop(1, shade(color, -0.12 * deep));
            ctx.fillStyle = strand;
            ctx.beginPath();
            ctx.moveTo(outer, h * 0.08);
            ctx.bezierCurveTo(side ? w * 0.7 : w * 0.3, h * 0.02 + drop * 0.25, inner, drop * 0.7, inner, drop + h * 0.45);
            ctx.quadraticCurveTo(inner, drop + h * 0.92, side ? w * 0.6 : w * 0.4, drop + h * 0.78);
            ctx.bezierCurveTo(side ? w * 0.75 : w * 0.25, drop + h * 0.6, outer, h, outer, h * 0.72);
            ctx.closePath();
            ctx.fill();
        }
        this.sprites.set(color, sprite);
        return sprite;
    }

    //? Paint a grid, touching only stitches whose colour changed and the ones
    //? around them: a stitch bleeds half a pixel over its neighbours, which
    //? would otherwise keep a faint outline of whatever was there before.
    //? Row -1 is filled in from row 0, or the V tops would leave notches.
    paint(grid) {
        const { ctx, w, h, rows, cols } = this;
        const stale = new Uint8Array(rows * cols);
        for (let r = 0; r < rows; r++) {
            for (let c = 0; c < cols; c++) {
                const i = r * cols + c;
                const color = grid.get(r, c);
                if (color === this.shown[i]) continue;
                this.shown[i] = color;
                for (let y = Math.max(0, r - 1); y <= Math.min(rows - 1, r + 1); y++) {
                    for (let x = Math.max(0, c - 1); x <= Math.min(cols - 1, c + 1); x++) stale[y * cols + x] = 1;
                }
            }
        }
        for (let i = 0; i < stale.length; i++) {
            if (!stale[i] || !this.shown[i]) continue;
            const r = Math.floor(i / cols);
            const x = (i % cols) * w;
            if (r === 0) ctx.drawImage(this.sprite(this.shown[i]), x, -h);
            ctx.drawImage(this.sprite(this.shown[i]), x, r * h);
        }
    }

    //? One repeat of plain knitting, as a CSS background for the page below.
    tile(color) {
        const tile = document.createElement('canvas');
        tile.width = this.w * 4;
        tile.height = this.h * 4;
        const ctx = tile.getContext('2d');
        for (let r = -2; r < 4; r++) {
            for (let c = 0; c < 4; c++) ctx.drawImage(this.sprite(color), c * this.w, r * this.h);
        }
        return {
            image: `url(${tile.toDataURL()})`,
            size: `${tile.width / this.dpr}px ${tile.height / this.dpr}px`,
        };
    }
}

//? Turn 0-9 of a real typeface into stitch bitmaps `rows` tall, so every page
//? knits its big number in its own face.
export function knitDigits(font, rows, maxCols) {
    const S = 12;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const face = (px) => font.replace('SIZE', `${px}px`);
    ctx.font = face(200);
    const probe = ctx.measureText('0');
    const tall = probe.actualBoundingBoxAscent + probe.actualBoundingBoxDescent;
    const px = (200 * rows * S * ROW_RATIO) / tall;
    ctx.font = face(px);
    const width = (d) => { const m = ctx.measureText(d); return m.actualBoundingBoxLeft + m.actualBoundingBoxRight; };
    const widest = Math.max(...'0123456789'.split('').map(width));
    const cols = Math.min(maxCols, Math.round(widest / S));
    const squeeze = Math.min(1, (cols * S) / widest);
    canvas.width = cols * S;
    canvas.height = Math.ceil(rows * S * ROW_RATIO);

    const digits = {};
    for (const d of '0123456789') {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.font = face(px);
        const m = ctx.measureText(d);
        // Fit each figure to the full height: old-style figures would dangle.
        const high = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent;
        ctx.translate(canvas.width / 2, 0);
        ctx.scale(squeeze, canvas.height / high);
        ctx.fillText(d, (m.actualBoundingBoxLeft - m.actualBoundingBoxRight) / 2, m.actualBoundingBoxAscent);
        const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
        digits[d] = Array.from({ length: rows }, (_, r) => {
            let row = '';
            for (let c = 0; c < cols; c++) {
                let sum = 0, count = 0;
                const y1 = Math.min(canvas.height, Math.round((r + 1) * S * ROW_RATIO));
                for (let y = Math.round(r * S * ROW_RATIO); y < y1; y += 2) {
                    for (let x = c * S; x < (c + 1) * S; x += 2) {
                        sum += data[(y * canvas.width + x) * 4 + 3];
                        count++;
                    }
                }
                row += sum / count > 118 ? '#' : '.';
            }
            return row;
        });
    }
    return digits;
}

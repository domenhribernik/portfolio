//? The rolled-up part of the knitting: a cylinder lying across the page, its
//? lining turning as it climbs, and the shadow it throws on what it uncovers.

import { Grid, Knit } from './knit.js';

const PERIOD = 8;      // rows before the lining repeats

export class Roll {
    constructor(knit, [base, fleck], height) {
        this.knit = knit;
        this.core = knit.h * 1.6;
        this.thickness = knit.h * 0.55;
        const widest = this.radius(height * knit.dpr);
        this.shadow = widest * 1.8;
        //? How far the roll and its shadow extend past the edge, in CSS px.
        this.reach = (widest + this.shadow) / knit.dpr;

        // One repeat of lining, with a spare row each side to sample into.
        const lining = document.createElement('canvas');
        const cloth = new Knit(lining, knit.cellWidth);
        cloth.resize(PERIOD + 3, knit.canvas.width / knit.dpr);
        const grid = new Grid(PERIOD + 3, cloth.cols);
        const middle = (cloth.cols - 1) / 2;
        grid.band(0, grid.rows, (r, c) => {
            const row = r % PERIOD;
            return row === 0 || (row === 4 && (c - middle) % 4 === 0) ? fleck : base;
        });
        cloth.paint(grid);
        this.lining = lining;

        this.canvas = document.createElement('canvas');
        this.canvas.className = 'roll';
        this.canvas.width = knit.canvas.width;
        this.canvas.height = Math.ceil(widest * 2 + this.shadow * 1.5);
        this.canvas.style.width = knit.canvas.style.width;
        this.canvas.style.height = `${this.canvas.height / knit.dpr}px`;
        this.ctx = this.canvas.getContext('2d');
        this.middle = this.shadow * 0.5 + widest;
    }

    //? A roll of cloth gets fatter by the area wound onto it.
    radius(wound) {
        return Math.sqrt(this.core ** 2 + (Math.max(0, wound) * this.thickness) / Math.PI);
    }

    //? `edge` is where the flat knitting ends, `wound` how much is rolled up,
    //? both in CSS pixels.
    draw(edge, wound) {
        const { ctx, middle, canvas, lining, knit } = this;
        const turned = wound * knit.dpr;
        const R = this.radius(turned);
        canvas.style.transform = `translateY(${edge - middle / knit.dpr}px)`;
        ctx.clearRect(0, 0, canvas.width, canvas.height);

        const cast = (from, to, alpha) => {
            const fade = ctx.createLinearGradient(0, from, 0, to);
            fade.addColorStop(0, `rgba(0,0,0,${alpha})`);
            fade.addColorStop(0.45, `rgba(0,0,0,${alpha * 0.3})`);
            fade.addColorStop(1, 'rgba(0,0,0,0)');
            ctx.fillStyle = fade;
            ctx.fillRect(0, Math.min(from, to), canvas.width, Math.abs(to - from));
        };
        cast(middle + R * 0.9, middle + R + this.shadow * 0.95, 0.6);
        cast(middle - R * 0.9, middle - R - this.shadow * 0.4, 0.3);

        // Wrap the lining round the cylinder, a thin slice at a time.
        const period = PERIOD * knit.h;
        const step = 2;
        for (let y = -R; y < R; y += step) {
            const at = Math.max(-1, Math.min(1, (y + step / 2) / R));
            const along = Math.asin(at) * R + turned;
            const source = knit.h + (((along % period) + period) % period);
            const span = Math.min(knit.h, step / Math.sqrt(Math.max(0.02, 1 - at * at)));
            ctx.drawImage(lining, 0, source, canvas.width, span, 0, middle + y, canvas.width, Math.min(step + 0.5, R - y));
        }

        const round = ctx.createLinearGradient(0, middle - R, 0, middle + R);
        round.addColorStop(0, 'rgba(0,0,0,0.42)');
        round.addColorStop(0.2, 'rgba(0,0,0,0.06)');
        round.addColorStop(0.36, 'rgba(255,255,255,0.24)');
        round.addColorStop(0.55, 'rgba(0,0,0,0)');
        round.addColorStop(1, 'rgba(0,0,0,0.58)');
        ctx.fillStyle = round;
        ctx.fillRect(0, middle - R, canvas.width, R * 2);
    }
}

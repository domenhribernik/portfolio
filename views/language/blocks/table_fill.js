import { h, inline, clozeLine } from './_dom.js';
import { parseCloze, checkAnswer } from '../logic.js';

// Response shape: rows, then cells, then one string per blank in the cell.

export function count(block) {
    return block.rows.flat().reduce((n, cell) => n + parseCloze(cell).blanks, 0);
}

export function grade(block, response) {
    const units = [];
    block.rows.forEach((row, r) => row.forEach((cell, c) => {
        parseCloze(cell).segments
            .filter((s) => s.answers)
            .forEach((seg, k) => units.push(checkAnswer(response?.[r]?.[c]?.[k], seg.answers, { strict: !!block.strict })));
    }));
    return units;
}

export function mount(block, ctx) {
    const cols = block.columns.map((c) => ({ label: c.label, lang: c.lang || 'plain' }));
    const cells = block.rows.map((row, r) => row.map((cell, c) =>
        clozeLine(cell, ctx.lang, `${row[0] ? row[0].replace(/[[\]|*`]/g, '') : `Row ${r + 1}`}, ${cols[c]?.label || ''}`)));
    const el = h('div', { class: 'table-wrap' },
        h('table', { class: 'lesson-table table-fill' },
            h('thead', {}, h('tr', {}, cols.map((c) => h('th', { scope: 'col', class: `col-${c.lang}` }, c.label)))),
            h('tbody', {}, cells.map((row) => h('tr', {}, row.map((cell, c) =>
                h(c === 0 ? 'th' : 'td', { scope: c === 0 ? 'row' : null, class: `col-${cols[c]?.lang || 'plain'}` }, cell.nodes)))))));
    return {
        el,
        slots: cells.flat().flatMap((c) => c.slots),
        read: () => cells.map((row) => row.map((c) => c.read())),
    };
}

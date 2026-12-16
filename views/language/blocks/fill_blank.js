import { h, inline, clozeLine } from './_dom.js';
import { parseCloze, checkAnswer } from '../logic.js';

// Response shape: one array per item, one string per blank.

export function count(block) {
    return block.items.reduce((n, it) => n + parseCloze(it.text).blanks, 0);
}

export function grade(block, response) {
    const units = [];
    block.items.forEach((it, i) => {
        parseCloze(it.text).segments
            .filter((s) => s.answers)
            .forEach((seg, j) => units.push(checkAnswer(response?.[i]?.[j], seg.answers, { strict: !!block.strict })));
    });
    return units;
}

export function mount(block, ctx) {
    const lines = block.items.map((it, i) => clozeLine(it.text, ctx.lang, `Sentence ${i + 1}`));
    const el = h('ol', { class: 'ex-list' }, block.items.map((it, i) => h('li', { class: 'ex-item' },
        h('p', { class: 'ex-sentence', lang: ctx.lang }, lines[i].nodes,
            it.hint ? h('span', { class: 'ex-hint', lang: ctx.from }, ` (${it.hint})`) : null),
        it.source ? h('p', { class: 'ex-source', lang: ctx.from }, inline(it.source, ctx.lang)) : null)));
    return { el, slots: lines.flatMap((l) => l.slots), read: () => lines.map((l) => l.read()) };
}

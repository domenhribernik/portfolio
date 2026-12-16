import { h, slot } from './_dom.js';
import { normalizeAnswer, seededShuffle } from '../logic.js';

// Response shape: the picked right-hand value per pair ('' when none).
// Graded by value, so two left items may share the same right side.

export function count(block) {
    return block.pairs.length;
}

export function grade(block, response) {
    return block.pairs.map((p, i) => {
        const given = response?.[i] ?? '';
        return { ok: given !== '' && normalizeAnswer(given) === normalizeAnswer(p.right), empty: given === '', expected: p.right, note: null };
    });
}

export function mount(block, ctx) {
    const rights = seededShuffle([...new Set(block.pairs.map((p) => p.right))], `${ctx.seed}:match`);
    const rows = block.pairs.map((p) => {
        const select = h('select', { class: 'match-select', 'aria-label': `Match for ${p.left}` },
            h('option', { value: '' }, 'Choose…'),
            rights.map((r) => h('option', { value: r }, r)));
        const cell = h('span', { class: 'match-pick' }, select);
        return {
            row: h('li', { class: 'match-row' }, h('span', { class: 'match-left' }, p.left), cell),
            select,
            slot: slot(cell, {
                clear() { select.value = ''; },
                lock(on) { select.disabled = on; },
                focus() { select.focus(); },
                filled: () => select.value !== '',
            }),
        };
    });
    return {
        el: h('ol', { class: 'match-list' }, rows.map((r) => r.row)),
        slots: rows.map((r) => r.slot),
        read: () => rows.map((r) => r.select.value),
    };
}

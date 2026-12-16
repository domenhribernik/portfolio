import { h, inline, slot, nextId } from './_dom.js';
import { seededShuffle } from '../logic.js';

// Response shape: one array of picked option strings per item.
// With several correct options, every one must be picked and nothing else.

export function count(block) {
    return block.items.length;
}

export function grade(block, response) {
    return block.items.map((it, i) => {
        const picked = new Set(response?.[i] || []);
        const ok = picked.size === it.correct.length && it.correct.every((c) => picked.has(c));
        return { ok, empty: picked.size === 0, expected: it.correct.join(' · '), note: null, explain: it.explain || null };
    });
}

export function mount(block, ctx) {
    const groups = block.items.map((it, i) => {
        const multi = it.correct.length > 1;
        const name = nextId('choice');
        const options = seededShuffle([...it.correct, ...it.wrong], `${ctx.seed}:${i}:${it.question}`);
        const inputs = options.map((opt) => h('input', { type: multi ? 'checkbox' : 'radio', name, value: opt }));
        const fieldset = h('fieldset', { class: 'ex-item choice' },
            h('legend', { class: 'ex-question' }, inline(it.question, ctx.lang),
                multi ? h('span', { class: 'ex-hint' }, ` (pick ${it.correct.length})`) : null),
            h('div', { class: 'choice-options' }, options.map((opt, k) =>
                h('label', { class: 'choice-option' }, inputs[k], h('span', { lang: ctx.lang }, opt)))));
        return {
            fieldset,
            read: () => inputs.filter((x) => x.checked).map((x) => x.value),
            slot: slot(fieldset, {
                clear() { inputs.forEach((x) => { x.checked = false; }); },
                lock(on) { inputs.forEach((x) => { x.disabled = on; }); },
                focus() { inputs[0]?.focus(); },
                filled: () => inputs.some((x) => x.checked),
            }),
        };
    });
    return {
        el: h('div', { class: 'ex-list' }, groups.map((g) => g.fieldset)),
        slots: groups.map((g) => g.slot),
        read: () => groups.map((g) => g.read()),
    };
}

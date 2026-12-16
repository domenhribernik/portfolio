import { h, inline, slot } from './_dom.js';
import { checkAnswer } from '../logic.js';

// Response shape: one string per item.

export function count(block) {
    return block.items.length;
}

export function grade(block, response) {
    return block.items.map((it, i) => checkAnswer(response?.[i], it.answers, { strict: !!block.strict }));
}

export function mount(block, ctx) {
    const rows = block.items.map((it, i) => {
        const input = h('input', {
            type: 'text', class: 'answer-line', lang: ctx.lang,
            autocomplete: 'off', autocapitalize: 'sentences', spellcheck: 'false',
            'aria-label': `Translation of sentence ${i + 1}`,
        });
        const li = h('li', { class: 'ex-item translate' },
            h('p', { class: 'ex-prompt', lang: ctx.from }, inline(it.source, ctx.lang)),
            h('div', { class: 'answer-wrap' }, input));
        return {
            li, input,
            slot: slot(li.lastChild, {
                clear() { input.value = ''; },
                lock(on) { input.readOnly = on; },
                focus() { input.focus(); },
                filled: () => input.value.trim() !== '',
            }),
        };
    });
    return {
        el: h('ol', { class: 'ex-list' }, rows.map((r) => r.li)),
        slots: rows.map((r) => r.slot),
        read: () => rows.map((r) => r.input.value),
    };
}

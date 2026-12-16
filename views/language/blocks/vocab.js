import { h } from './_dom.js';

export function render(block, ctx) {
    return h('section', { class: 'vocab' },
        block.title ? h('h3', { class: 'block-title' }, block.title) : null,
        h('dl', { class: 'vocab-list' }, block.items.map((it) => h('div', { class: 'vocab-row' },
            h('dt', { class: 'vocab-term', lang: ctx.lang }, it.term),
            h('dd', { class: 'vocab-meaning', lang: ctx.from }, it.meaning,
                it.note ? h('span', { class: 'vocab-note' }, it.note) : null)))));
}

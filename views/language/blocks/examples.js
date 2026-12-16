import { h, inline } from './_dom.js';

export function render(block, ctx) {
    return h('ul', { class: 'examples' }, block.items.map((it) =>
        h('li', { class: 'example' },
            h('p', { class: 'ex-target', lang: ctx.lang }, inline(it.target, ctx.lang)),
            h('p', { class: 'ex-source', lang: ctx.from }, inline(it.source, ctx.lang)),
            it.note ? h('p', { class: 'ex-note' }, inline(it.note, ctx.lang)) : null)));
}

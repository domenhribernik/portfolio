import { h, inline } from './_dom.js';

export function render(block, ctx) {
    return h('section', { class: 'dialogue' },
        block.title ? h('h3', { class: 'block-title' }, block.title) : null,
        h('ol', { class: 'dialogue-lines' }, block.lines.map((line) => h('li', { class: 'dialogue-line' },
            h('span', { class: 'speaker' }, line.speaker),
            h('div', { class: 'dialogue-said' },
                h('p', { class: 'ex-target', lang: ctx.lang }, inline(line.target, ctx.lang)),
                line.source ? h('p', { class: 'ex-source', lang: ctx.from }, inline(line.source, ctx.lang)) : null)))));
}

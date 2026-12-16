import { h, prose } from './_dom.js';

export function render(block, ctx) {
    return h('div', { class: 'lesson-text' }, prose(block.text, ctx.lang));
}

import { h } from './_dom.js';

// Level 2 headings carry the id the 'On this page' rail scrolls to
// (tocFromTheory in logic.js builds the same id from the block index).
export function render(block, ctx) {
    const level = block.level === 3 ? 3 : 2;
    return h(`h${level}`, { class: `lesson-h${level}`, id: `s-${ctx.index}`, tabindex: '-1' }, block.text);
}

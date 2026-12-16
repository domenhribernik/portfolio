import { h, prose, icon } from './_dom.js';

const TONES = {
    rule: { icon: 'fa-thumbtack', label: 'Rule' },
    tip: { icon: 'fa-lightbulb', label: 'Tip' },
    warning: { icon: 'fa-triangle-exclamation', label: 'Watch out' },
    note: { icon: 'fa-circle-info', label: 'Note' },
};

export function render(block, ctx) {
    const tone = TONES[block.tone] || TONES.note;
    return h('aside', { class: `callout callout-${block.tone}` },
        h('p', { class: 'callout-title' },
            icon(tone.icon, 'callout-icon'),
            h('span', {}, block.title || tone.label)),
        h('div', { class: 'callout-body' }, prose(block.text, ctx.lang)));
}

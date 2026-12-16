import { h, inline, slot, nextId } from './_dom.js';
import { parseChoiceText, seededShuffle } from '../logic.js';

// Response shape: one array per item, one picked option (or null) per group.

export function count(block) {
    return block.items.reduce((n, it) => n + parseChoiceText(it.text).groups, 0);
}

export function grade(block, response) {
    const units = [];
    block.items.forEach((it, i) => {
        parseChoiceText(it.text).segments
            .filter((s) => s.options)
            .forEach((seg, g) => {
                const given = response?.[i]?.[g] ?? null;
                const expected = seg.options[seg.correct];
                units.push({ ok: given === expected, empty: given === null, expected, note: null });
            });
    });
    return units;
}

export function mount(block, ctx) {
    const items = block.items.map((it, i) => {
        const reads = [];
        const slots = [];
        const nodes = parseChoiceText(it.text).segments.map((seg, g) => {
            if (seg.text !== undefined) return inline(seg.text, ctx.lang);
            const name = nextId('pick');
            const options = seededShuffle(seg.options, `${ctx.seed}:${i}:${g}:${it.text}`);
            const inputs = options.map((opt) => h('input', { type: 'radio', name, value: opt, class: 'sr-only' }));
            const wrap = h('span', { class: 'pick-group', role: 'radiogroup', 'aria-label': `Sentence ${i + 1}, choose one` },
                options.map((opt, k) => h('label', { class: 'pick-option' }, inputs[k], h('span', {}, opt))));
            reads.push(() => inputs.find((x) => x.checked)?.value ?? null);
            slots.push(slot(wrap, {
                clear() { inputs.forEach((x) => { x.checked = false; }); },
                lock(on) { inputs.forEach((x) => { x.disabled = on; }); },
                focus() { inputs[0]?.focus(); },
                filled: () => inputs.some((x) => x.checked),
            }));
            return wrap;
        });
        const li = h('li', { class: 'ex-item' },
            h('p', { class: 'ex-sentence', lang: ctx.lang }, nodes),
            it.source ? h('p', { class: 'ex-source', lang: ctx.from }, inline(it.source, ctx.lang)) : null);
        return { li, slots, read: () => reads.map((r) => r()) };
    });
    return {
        el: h('ol', { class: 'ex-list' }, items.map((x) => x.li)),
        slots: items.flatMap((x) => x.slots),
        read: () => items.map((x) => x.read()),
    };
}

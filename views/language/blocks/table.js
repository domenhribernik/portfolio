import { h, inline } from './_dom.js';

export function render(block, ctx) {
    const cols = block.columns.map((c) => ({ label: c.label, lang: c.lang || 'plain' }));
    const langAttr = (c) => (c.lang === 'target' ? ctx.lang : c.lang === 'source' ? ctx.from : null);
    return h('div', { class: 'table-wrap' },
        h('table', { class: 'lesson-table' },
            block.caption ? h('caption', {}, block.caption) : null,
            h('thead', {}, h('tr', {}, cols.map((c) => h('th', { scope: 'col', class: `col-${c.lang}` }, c.label)))),
            h('tbody', {}, block.rows.map((row) => h('tr', {},
                row.map((cell, i) => h(i === 0 ? 'th' : 'td',
                    { scope: i === 0 ? 'row' : null, class: `col-${cols[i]?.lang || 'plain'}`, lang: langAttr(cols[i] || {}) },
                    inline(cell, ctx.lang))))))));
}

/* Markup for one project tile: a screenshot of the running project (or,
   without one, the address it opens), its name, and a line or two about
   it. The whole tile is one link; secondary links (e.g. source code) sit
   under it as their own small links, never nested inside.

   Styles: tile.css beside this file. Decisions: logic.js. */

const esc = s => String(s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');

//? A break opportunity after each "." so a large address wraps as
//  "ajsapetspa." / "com" rather than mid-word.
const breakable = s => esc(s).replace(/\./g, '.<wbr>');

const target = newTab => (newTab ? ' target="_blank" rel="noopener"' : '');

function frameHtml(model) {
    if (model.image) {
        return `<span class="ptile__frame">
            <img class="ptile__shot" src="${esc(model.image)}" alt="" loading="lazy" decoding="async">
        </span>`;
    }
    const small = model.plate.small ? `<span class="ptile__plate-host">${esc(model.plate.small)}</span>` : '';
    return `<span class="ptile__frame ptile__frame--plate" aria-hidden="true">
            ${small}<span class="ptile__plate-big" style="--plate-size:${Number(model.plate.size) || 15}cqi">${breakable(model.plate.big)}</span>
        </span>`;
}

/* size: 'lg' spans half the wall; anything else is a standard tile. */
export function tileHtml(model, { size = '', headingLevel = 3 } = {}) {
    const h = `h${headingLevel}`;
    const meta = model.meta ? `<span class="ptile__meta">${esc(model.meta)}</span>` : '';
    const body = `
        ${frameHtml(model)}
        <${h} class="ptile__title"><span class="ptile__name">${esc(model.title)}</span></${h}>
        <p class="ptile__blurb">${esc(model.blurb)}</p>
        ${meta}`;
    const card = model.href
        ? `<a class="ptile__link" href="${esc(model.href)}"${target(model.newTab)}>${body}</a>`
        : `<div class="ptile__link">${body}</div>`;
    const extras = model.extras.length
        ? `<p class="ptile__extras">${model.extras.map(x =>
            `<a href="${esc(x.href)}"${target(x.newTab)}>${esc(x.label)}</a>`).join('')}</p>`
        : '';
    return `<article class="ptile${size ? ` ptile--${size}` : ''}" data-key="${esc(model.key || '')}">${card}${extras}</article>`;
}

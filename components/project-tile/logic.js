/* DOM-free decisions for the project tile, the one card the homepage
   projects block and the views/projects wall both print. Tested by
   tests/project-tile-logic.test.mjs. */

import { primaryLink, secondaryLinks, opensNewTab, resolveLink } from '../project-links.js';

const PROD_HOST = 'domenhribernik.com';

const EXTRA_LABELS = {
    visitSite: 'Website',
    readMore: 'Read more',
    code: 'Source code',
    demo: 'Demo',
};

/* The opening sentence of a description, for the homepage where a tile
   gets one line rather than a paragraph. A sentence ends at . ! or ?
   followed by a space and a capital, so "Put share. in front of" stays
   one sentence. */
export function firstSentence(text) {
    const s = String(text || '').trim();
    const m = s.match(/^.*?[.!?](?=\s+["'(]?[A-ZČŠŽ])/s);
    return m ? m[0] : s;
}

/* Where a registry link actually goes, for printing it. Internal links
   ("views/workout") map to their public address on the production host. */
export function destination(href) {
    if (!href || href === '#') return null;
    if (/^[a-z][a-z0-9+.-]*:/i.test(href)) {
        let url;
        try { url = new URL(href); } catch { return null; }
        const host = url.hostname.replace(/^www\./, '');
        const segments = url.pathname.split('/').filter(Boolean);
        return { external: true, host, last: segments.at(-1) || '' };
    }
    const segments = href.replace(/^views\//, '').split('/').filter(Boolean);
    return { external: false, host: PROD_HOST, last: segments.at(-1) || '' };
}

/* A plate's type size, in cqi of the frame: as large as possible (15)
   while the longest unbreakable run still fits one line. tile.js breaks
   only after "."; Bricolage 800 at -0.04em runs under 0.56em a character. */
export function plateSize(text) {
    const longest = Math.max(...String(text).split(/(?<=\.)/).map(part => part.length));
    return Math.min(15, Math.floor(94 / (longest * 0.56)));
}

/* Plates sitting side by side read as one set, so a group shares the
   smallest size any of its plates needs. Mutates and returns the models. */
export function unifyPlates(models) {
    const sizes = models.filter(m => !m.image).map(m => m.plate.size);
    if (sizes.length) {
        const size = Math.min(...sizes);
        models.forEach(m => { if (!m.image) m.plate.size = size; });
    }
    return models;
}

/* Everything a tile prints, from one registry entry.
   site:  the rendering page's prefix back to the site root ('' or '../../').
   blurb: 'full' prints the whole description, 'first' only its opener. */
export function tileModel(entry, { site = '', blurb = 'full' } = {}) {
    const { kind, href } = primaryLink(entry.links);
    const dest = destination(kind ? href : null);

    //? Only a link that leaves the site earns a printed address under the
    //  text; a project of this site is just its name. The registry's
    //  `badge` is deliberately not printed here (the owner asked for the
    //  tiles to carry no labels), and no other page prints it either.
    const meta = dest && dest.external ? dest.host : '';

    //? With no screenshot, the frame prints the address the tile opens,
    //  the way a browser bar would, rather than a stand-in icon.
    //  A file at the end of the path (a PDF) is not worth setting large, so
    //  the host carries the plate instead.
    const isFile = dest && /\.[a-z0-9]{2,4}$/i.test(dest.last);
    const plate = dest
        ? (dest.external && (!dest.last || isFile)
            ? { small: '', big: dest.host }
            : { small: dest.host, big: '/' + dest.last })
        : { small: '', big: entry.title };

    plate.size = plateSize(plate.big);

    //? A plate that already shows the host makes the address line an echo.
    const shownOnPlate = !entry.image && meta && (plate.big === meta || plate.small === meta);

    return {
        key: entry.key,
        title: entry.title,
        href: kind ? resolveLink(href, site) : null,
        newTab: opensNewTab(kind, entry),
        blurb: blurb === 'first' ? firstSentence(entry.description) : entry.description,
        image: entry.image ? resolveLink(entry.image, site) : null,
        meta: shownOnPlate ? '' : meta,
        plate,
        extras: secondaryLinks(entry.links).map(link => ({
            href: resolveLink(link.href, site),
            label: EXTRA_LABELS[link.kind] || link.label,
            newTab: opensNewTab(link.kind, entry),
        })),
    };
}

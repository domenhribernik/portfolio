//? Pure decision and templating logic for the SEO generator. No fs, no git,
//? no DOM: everything here takes plain data and returns strings, so it is
//? unit-testable by tests/seo-generate.test.mjs.

export function escapeHtml(s) {
    return String(s)
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#39;');
}

//? XML attribute/text escaping is the same five entities.
export const escapeXml = escapeHtml;

//? Clip a plain-text excerpt to a word boundary near `max` characters,
//? for meta descriptions (Google truncates around 160).
export function clipDescription(text, max = 160) {
    const t = String(text).replace(/\s+/g, ' ').trim();
    if (t.length <= max) return t;
    const clipped = t.slice(0, max);
    const cut = clipped.lastIndexOf(' ');
    return (cut > 60 ? clipped.slice(0, cut) : clipped).replace(/[.,;:!?]$/, '');
}

//? ---------------------------------------------------------------- inventory

//? Build the ordered list of site-root-relative page paths for the sitemap.
//? `registryPages` are internal links pulled from project-data.js entries,
//? `extras` come from config, `notDeployed` and `noindexed` are excluded.
//? '' (the homepage) is always first; everything else is deduped and kept
//? in first-seen order: registry order, then extras.
export function buildInventory({ registryPages, extras, notDeployed, noindexed }) {
    const drop = new Set([...notDeployed, ...noindexed]);
    const seen = new Set();
    const pages = [''];
    for (const p of [...registryPages, ...extras]) {
        const path = String(p).replace(/\/+$/, '');
        if (!path || seen.has(path) || drop.has(path)) continue;
        seen.add(path);
        pages.push(path);
    }
    return pages;
}

//? Extract the site-internal page paths ('views/...') from the registry, in
//? registry order. External links (https://...) are skipped. Link priority
//? per entry matches project-links.js: visitSite, else readMore, else code.
export function registryInternalPages(projects) {
    const pages = [];
    for (const entry of Object.values(projects)) {
        const href = entry.links?.visitSite || entry.links?.readMore || entry.links?.code || '';
        if (/^views\//.test(href)) pages.push(href.replace(/\/+$/, ''));
    }
    return pages;
}

//? The public URL for a site-root-relative page path. The server 301s
//? /views/<x>/ to /<x>/, so anything Google reads (sitemap <loc>, canonical,
//? og:url, JSON-LD) must use the short form or it points at a redirect and
//? the page never indexes. '' is the homepage; nested paths keep their tail
//? ('views/music/analysis' -> '/music/analysis/').
export function publicUrl(origin, path) {
    const rel = String(path).replace(/^\/+|\/+$/g, '').replace(/^views(?:\/|$)/, '');
    return `${String(origin).replace(/\/+$/, '')}/${rel ? `${rel}/` : ''}`;
}

//? ---------------------------------------------------------------- sitemap

//? entries: [{ loc, lastmod?, priority }] with loc already absolute.
export function sitemapXml(entries) {
    const urls = entries.map(({ loc, lastmod, priority }) => {
        const parts = [`        <loc>${escapeXml(loc)}</loc>`];
        if (lastmod) parts.push(`        <lastmod>${escapeXml(lastmod)}</lastmod>`);
        if (priority) parts.push(`        <priority>${escapeXml(priority)}</priority>`);
        return `    <url>\n${parts.join('\n')}\n    </url>`;
    });
    return `<?xml version="1.0" encoding="UTF-8"?>\n` +
        `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
        `${urls.join('\n')}\n` +
        `</urlset>\n`;
}

//? ---------------------------------------------------------------- markers

//? Replace the content between two marker comments, keeping the markers and
//? the surrounding bytes untouched. Idempotent: running the replacement
//? twice with the same content yields the same document. Throws when the
//? markers are missing or out of order so a stale template fails loudly.
export function replaceBetweenMarkers(source, startMarker, endMarker, content) {
    const start = source.indexOf(startMarker);
    const end = source.indexOf(endMarker);
    if (start === -1 || end === -1) {
        throw new Error(`Marker not found: ${start === -1 ? startMarker : endMarker}`);
    }
    if (end < start) throw new Error(`Markers out of order: ${endMarker} before ${startMarker}`);
    const before = source.slice(0, start + startMarker.length);
    const after = source.slice(end);
    return `${before}\n${content}\n${after}`;
}

//? ------------------------------------------------- projects fallbacks

//? One fallback list item. `site` is the rendering page's prefix back to
//? the site root ('' on the homepage, '../../' on views/projects), applied
//? to internal registry links only.
function fallbackItem(entry, site) {
    const href = entry.links?.visitSite || entry.links?.readMore || entry.links?.code || '';
    const resolved = /^[a-z][a-z0-9+.-]*:/i.test(href) ? href : site + href;
    const title = escapeHtml(entry.title);
    const desc = escapeHtml(entry.description);
    const a = href ? `<a href="${escapeHtml(resolved)}">${title}</a>` : title;
    return `            <li>${a}: ${desc}</li>`;
}

//? Static, crawlable stand-in for the <projects-index> homepage block.
//? Real light DOM (not <noscript>): projects-index.js overwrites this
//? wholesale at hydration, so it only ever renders for non-JS crawlers and
//? readers. Mirrors the block: the homepage picks (registry entries, in
//? order, from homepageEntries()) and the link to views/projects.
export function projectsFallbackHtml(projects, entries) {
    return [
        '        <div class="pindex-fallback">',
        '            <ul>',
        ...entries.map(e => fallbackItem(e, '')),
        '            </ul>',
        `            <p><a href="views/projects/">See all ${Object.keys(projects).length} projects</a></p>`,
        '        </div>',
    ].join('\n');
}

//? Static, crawlable stand-in for the views/projects wall, replaced
//? wholesale by its script.js at hydration. Takes the groups buildWall()
//? returns, so it lists every entry in the page's own order; internal
//? links climb out of views/projects.
export function archiveFallbackHtml(groups) {
    const lines = ['            <div class="wall-fallback">'];
    for (const { label, entries } of groups) {
        lines.push(`                <h2>${escapeHtml(label)}</h2>`);
        lines.push('                <ul>');
        lines.push(...entries.map(e => '    ' + fallbackItem(e, '../../')));
        lines.push('                </ul>');
    }
    lines.push('            </div>');
    return lines.join('\n');
}

//? ------------------------------------------------------ tells guide fallback

//? The four cells of the Tells grid plus the seam, in reading order. Mirrors
//? QUADRANTS in views/tells/logic.js; kept here rather than imported because
//? the generator must not depend on a view's runtime module.
const TELLS_QUADRANTS = [
    ['fallacy', 'Fallacy', 'In the argument, by accident'],
    ['rhetoric', 'Rhetoric', 'In the argument, on purpose'],
    ['bias', 'Bias', 'In the head, by accident'],
    ['exploit', 'Exploit', 'In the head, on purpose'],
    ['seam', 'On the seam', 'Either, depending on who is doing it'],
];

function tellsQuadrant(entry) {
    const { site, intent } = entry.axis || {};
    if (intent === 'both') return 'seam';
    if (site === 'argument') return intent === 'deliberate' ? 'rhetoric' : 'fallacy';
    return intent === 'deliberate' ? 'exploit' : 'bias';
}

//? Every plate as static text inside views/tells/index.html, grouped by
//? quadrant. The guide fetches data/catalog.json and renders on the client, so
//? without this a crawler gets the masthead and nothing the page is about:
//? 48 hand-written definitions that are the whole reason to index it.
//? script.js clears the block on load, so it never double-renders.
export function tellsFallbackHtml(catalog) {
    const entries = catalog.entries || [];
    const lines = ['            <div class="tells-fallback">'];

    for (const [key, label, axis] of TELLS_QUADRANTS) {
        const group = entries.filter((e) => tellsQuadrant(e) === key);
        if (!group.length) continue;
        lines.push(`                <h2>${escapeHtml(label)}</h2>`);
        lines.push(`                <p>${escapeHtml(axis)}</p>`);
        lines.push('                <ul>');
        for (const e of group) {
            lines.push(
                `                    <li><a href="#/t/${escapeHtml(e.id)}">${escapeHtml(e.name)}</a>: `
                + `${escapeHtml(e.gist)}</li>`,
            );
        }
        lines.push('                </ul>');
    }

    lines.push('            </div>');
    return lines.join('\n');
}

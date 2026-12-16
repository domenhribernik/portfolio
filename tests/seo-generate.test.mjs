/* Unit tests for tools/seo/logic.js (the SEO generator's pure logic).
   Run with: node --test tests/ */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { buildWall } from '../views/projects/logic.js';
import {
    escapeHtml,
    clipDescription,
    buildInventory,
    registryInternalPages,
    sitemapXml,
    replaceBetweenMarkers,
    projectsFallbackHtml,
    archiveFallbackHtml,
    postsFallbackHtml,
    blogPostPage,
    validateSlug,
    tellsFallbackHtml,
    publicUrl,
} from '../tools/seo/logic.js';
import { SITE_ORIGIN } from '../tools/seo/config.js';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

test('escapeHtml covers the five entities', () => {
    assert.equal(escapeHtml(`<a href="x">Q&A 'y'</a>`),
        '&lt;a href=&quot;x&quot;&gt;Q&amp;A &#39;y&#39;&lt;/a&gt;');
});

test('clipDescription keeps short text and clips long text at a word', () => {
    assert.equal(clipDescription('Short and sweet.'), 'Short and sweet.');
    const long = 'word '.repeat(60);
    const clipped = clipDescription(long, 160);
    assert.ok(clipped.length <= 160);
    assert.ok(!clipped.endsWith(' '));
    assert.ok(!/[.,;:!?]$/.test(clipped));
});

test('registryInternalPages picks internal links by priority and skips externals', () => {
    const pages = registryInternalPages({
        a: { links: { visitSite: 'views/one' } },
        b: { links: { visitSite: 'https://elsewhere.com' } },
        c: { links: { readMore: 'views/two/', code: 'https://github.com/x' } },
        d: { links: { code: 'https://github.com/y' } },
    });
    assert.deepEqual(pages, ['views/one', 'views/two']);
});

test('buildInventory starts at the homepage, dedupes, and drops exclusions', () => {
    const pages = buildInventory({
        registryPages: ['views/a', 'views/b', 'views/a'],
        extras: ['views/b', 'views/c', 'views/gone', 'views/hidden'],
        notDeployed: ['views/gone'],
        noindexed: ['views/hidden'],
    });
    assert.deepEqual(pages, ['', 'views/a', 'views/b', 'views/c']);
});

test('sitemapXml emits well-formed urlset with escaped locs', () => {
    const xml = sitemapXml([
        { loc: 'https://example.com/', lastmod: '2026-01-02', priority: '1.0' },
        { loc: 'https://example.com/a&b/', priority: '0.4' },
    ]);
    assert.ok(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>'));
    assert.ok(xml.includes('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'));
    assert.equal((xml.match(/<url>/g) || []).length, 2);
    assert.equal((xml.match(/<\/url>/g) || []).length, 2);
    assert.ok(xml.includes('<loc>https://example.com/a&amp;b/</loc>'));
    assert.ok(xml.includes('<lastmod>2026-01-02</lastmod>'));
    assert.ok(!/&(?!amp;|lt;|gt;|quot;|#39;)/.test(xml), 'no raw ampersands');
    assert.ok(xml.endsWith('</urlset>\n'));
});

test('replaceBetweenMarkers is idempotent and preserves surroundings', () => {
    const doc = 'before\n<!-- s -->\nold stuff\n<!-- e -->\nafter';
    const once = replaceBetweenMarkers(doc, '<!-- s -->', '<!-- e -->', 'NEW');
    const twice = replaceBetweenMarkers(once, '<!-- s -->', '<!-- e -->', 'NEW');
    assert.equal(once, 'before\n<!-- s -->\nNEW\n<!-- e -->\nafter');
    assert.equal(once, twice);
});

test('replaceBetweenMarkers throws on missing or reversed markers', () => {
    assert.throws(() => replaceBetweenMarkers('no markers', '<!-- s -->', '<!-- e -->', 'x'),
        /Marker not found/);
    assert.throws(() => replaceBetweenMarkers('<!-- e -->\n<!-- s -->', '<!-- s -->', '<!-- e -->', 'x'),
        /out of order/);
});

const sampleProjects = {
    pro: {
        category: 'professional',
        title: 'Client & Co',
        description: 'Quotes "here" stay safe.',
        links: { visitSite: 'https://client.example' },
    },
    flag: {
        category: 'passion',
        title: 'Flagship App',
        description: 'The important one.',
        links: { visitSite: 'views/flag' },
    },
    minor: {
        category: 'passion',
        title: 'Minor App',
        description: 'The other one.',
        links: { visitSite: 'views/minor' },
    },
    academic: {
        category: 'academic',
        title: 'Thesis',
        description: 'Not on the front page.',
        links: { readMore: 'views/thesis' },
    },
};

test('projectsFallbackHtml lists exactly the homepage picks, in order, plus the all-projects link', () => {
    const picks = [{ key: 'minor', ...sampleProjects.minor }, { key: 'flag', ...sampleProjects.flag }];
    const html = projectsFallbackHtml(sampleProjects, picks);
    assert.ok(html.indexOf('Minor App') < html.indexOf('Flagship App'), 'picks keep their order');
    assert.ok(!html.includes('Client &amp; Co'), 'unpicked entries stay off the homepage');
    assert.ok(!html.includes('Thesis'), 'unpicked entries stay off the homepage');
    assert.ok(html.includes('<a href="views/flag">'), 'homepage links stay root-relative');
    assert.ok(html.includes(`See all ${Object.keys(sampleProjects).length} projects`));
    assert.ok(html.includes('href="views/projects/"'));
});

test('archiveFallbackHtml lists the wall groups in order with page-relative links', () => {
    const html = archiveFallbackHtml(buildWall(sampleProjects, ['flag']));
    for (const title of ['Client &amp; Co', 'Flagship App', 'Minor App', 'Thesis']) {
        assert.ok(html.includes(title), `${title} present`);
    }
    assert.ok(html.includes('Quotes &quot;here&quot; stay safe.'), 'descriptions are escaped');
    assert.ok(html.indexOf('Personal projects') < html.indexOf('Client work'), 'groups in page order');
    assert.ok(html.indexOf('Client work') < html.indexOf('Academic'), 'groups in page order');
    assert.ok(html.indexOf('Flagship App') < html.indexOf('Minor App'), 'ranked entries lead');
    assert.ok(html.includes('<a href="../../views/flag">'), 'internal links climb out of views/projects');
    assert.ok(html.includes('<a href="https://client.example">'), 'external links untouched');
});

test('postsFallbackHtml renders cards matching the hydrated markup', () => {
    const html = postsFallbackHtml([{
        slug: 'my-post',
        meta: { title: 'A <Title>', date: '2026-05-28', tag: 'Essays' },
        minutes: 3,
        snippet: 'Some & snippet',
        dateLabel: 'May 28, 2026',
    }]);
    assert.ok(html.includes('href="my-post/"'));
    assert.ok(html.includes('post-card__title">A &lt;Title&gt;</h2>'));
    assert.ok(html.includes('Some &amp; snippet'));
    assert.ok(html.includes('<time datetime="2026-05-28">May 28, 2026</time>'));
    assert.ok(html.includes('3 min read'));
});

test('blogPostPage emits a full document with canonical, OG and BlogPosting', () => {
    const page = blogPostPage({
        slug: 'my-post',
        meta: {
            title: 'My Post', date: '2026-05-28', author: 'Domen Hribernik',
            tag: 'Essays', excerpt: 'What it says.',
        },
        bodyHtml: '<p>Hello.</p>',
        minutes: 2,
        dateLabel: 'May 28, 2026',
        dateModified: '2026-06-08',
        origin: 'https://example.com',
    });
    assert.ok(page.startsWith('<!DOCTYPE html>'));
    assert.ok(page.includes('GENERATED by tools/seo/generate.js'));
    assert.ok(page.includes('<title>My Post | Domen Hribernik</title>'));
    assert.ok(page.includes('<link rel="canonical" href="https://example.com/blog/my-post/">'));
    assert.ok(page.includes('"item": "https://example.com/blog/"'), 'breadcrumb points at the short blog URL');
    assert.ok(!page.includes('example.com/views/'), 'no redirecting /views/ URL in the head');
    assert.ok(page.includes('"@type": "BlogPosting"'));
    assert.ok(page.includes('"dateModified": "2026-06-08"'));
    assert.ok(page.includes('"@type": "BreadcrumbList"'));
    assert.ok(page.includes('property="og:type" content="article"'));
    assert.ok(page.includes('article:published_time'));
    assert.ok(page.includes('<p>Hello.</p>'));
    assert.ok(page.includes('post-shell is-ready'));
    assert.ok(page.includes('main-navbar site="../../../"'));
});

test('validateSlug accepts url-safe slugs and rejects collisions', () => {
    assert.equal(validateSlug('building-this-blog'), 'building-this-blog');
    assert.throws(() => validateSlug('Bad Slug'), /Invalid slug/);
    assert.throws(() => validateSlug('../escape'), /Invalid slug/);
    assert.throws(() => validateSlug('posts'), /collides/);
    assert.throws(() => validateSlug('post.html'), /Invalid slug|collides/);
});

/* The Tells guide draws its 48 plates from data/catalog.json on the client, so
   without a prerendered fallback a crawler sees the shell and none of the
   content the page is actually about. */

test('the tells fallback prints every plate as crawlable text', () => {
    const catalog = {
        entries: [
            { id: 'strawman', no: 1, name: 'Strawman', gist: 'Refuting a weaker version.',
              axis: { site: 'argument', intent: 'accident' } },
            { id: 'anchoring', no: 5, name: 'Anchoring', gist: 'The first number drags the rest.',
              axis: { site: 'judgment', intent: 'accident' } },
            { id: 'scarcity', no: 10, name: 'Scarcity', gist: 'Short supply, so wanting it stops being a decision.',
              axis: { site: 'judgment', intent: 'deliberate' } },
            { id: 'cherry', no: 13, name: 'Cherry-picking', gist: 'Showing only what supports the case.',
              axis: { site: 'argument', intent: 'both' } },
        ],
    };
    const html = tellsFallbackHtml(catalog);

    for (const entry of catalog.entries) {
        assert.ok(html.includes(entry.name), `missing ${entry.name}`);
        assert.ok(html.includes(entry.gist), `missing the gist of ${entry.name}`);
        assert.ok(html.includes(`#/t/${entry.id}`), `missing a deep link to ${entry.id}`);
    }
    // Grouped under the quadrant headings, so the structure survives too.
    for (const heading of ['Fallacy', 'Bias', 'Exploit', 'On the seam']) {
        assert.ok(html.includes(heading), `missing the ${heading} heading`);
    }
});

test('the tells fallback escapes catalog prose rather than trusting it', () => {
    const html = tellsFallbackHtml({
        entries: [{ id: 'x', no: 1, name: 'A <script>', gist: 'Quote " and & here.',
                    axis: { site: 'argument', intent: 'accident' } }],
    });
    assert.ok(!html.includes('<script>'), 'raw markup reached the page');
    assert.ok(html.includes('&lt;script&gt;'));
    assert.ok(html.includes('&amp;'));
});

test('the committed tells page carries the markers the generator writes between', () => {
    const page = readFileSync(join(ROOT, 'views/tells/index.html'), 'utf8');
    assert.ok(page.includes('<!-- seo:tells:start'), 'no start marker');
    assert.ok(page.includes('<!-- seo:tells:end -->'), 'no end marker');
});

test('publicUrl drops the views/ prefix the server redirects away', () => {
    assert.equal(publicUrl('https://example.com', ''), 'https://example.com/');
    assert.equal(publicUrl('https://example.com/', 'views/nebo'), 'https://example.com/nebo/');
    assert.equal(publicUrl('https://example.com', 'views/nebo/'), 'https://example.com/nebo/');
    assert.equal(publicUrl('https://example.com', 'views/blog/my-post'), 'https://example.com/blog/my-post/');
    assert.equal(publicUrl('https://example.com', 'views/viewsy'), 'https://example.com/viewsy/');
});

//? /views/<x>/ answers 301 on prod, so a canonical, og:url or sitemap <loc>
//? in that form makes Google file the page under "Page with redirect" and
//? index nothing. Guards the hand-edited heads as well as the generator.
test('no committed page tells Google to index a redirecting /views/ URL', () => {
    const redirecting = `${SITE_ORIGIN}/views/`;
    const offenders = [];
    const check = (rel) => {
        const [head] = readFileSync(join(ROOT, rel), 'utf8').split('</head>');
        if (head.includes(redirecting)) offenders.push(rel);
    };
    check('index.html');
    for (const dir of readdirSync(join(ROOT, 'views'))) {
        if (existsSync(join(ROOT, 'views', dir, 'index.html'))) check(`views/${dir}/index.html`);
    }
    for (const dir of readdirSync(join(ROOT, 'views/blog'))) {
        if (existsSync(join(ROOT, 'views/blog', dir, 'index.html'))) check(`views/blog/${dir}/index.html`);
    }
    assert.deepEqual(offenders, [], `heads still point at ${redirecting}...`);
    assert.ok(!readFileSync(join(ROOT, 'sitemap.xml'), 'utf8').includes(redirecting),
        'sitemap lists redirecting URLs');
});

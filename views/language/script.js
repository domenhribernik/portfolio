// views/language: language lessons with a test at the end.
//
// One document, screens chosen by the hash so components/back-link.js can walk
// them back: #/  #/sl-from-en  #/sl-from-en/<author>  #/sl-from-en/<author>/<slug>
// #/mine[/<id>|/new]. A course is the pair: the language learned, then the one
// it is taught in.
// Decisions live in logic.js; each lesson component renders from its own
// blocks/<type>.js, loaded by the type name components.json declares.

import {
    languageName, languageNative, languageFlag, courseName, parseRoute, routeHash, withDefaults, tocFromTheory, tally,
    scoreMessage, validateLesson, errorBlockKey, parseLessonJson, formatDay, plainText,
} from './logic.js';
import { loginUrl } from '../../components/auth-gate.js';
import { h, icon, inline as inlineText } from './blocks/_dom.js';

const API = '../../app/controllers/language-controller.php';
const MCP_URL = new URL('../../app/proxys/language-mcp.php', location.href).href;

const app = document.getElementById('app');
const crumbsEl = document.getElementById('crumbs');
const topRight = document.getElementById('topRight');

let me = null;          // { user: {id, username, name}, can_author }
let manifest = null;    // components.json
const loaded = new Map();
let screenToken = 0;    // a slow response for a screen we already left is dropped
let cleanups = [];      // observers and listeners owned by the current screen
let leaveGuard = null;  // returns true while the editor holds unsaved changes
let currentHash = location.hash;
let restoringHash = false;

const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** replaceChildren that skips null and false, like h() does. The DOM method would print them as text. */
function put(el, ...children) {
    el.replaceChildren(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
}

// ------------------------------------------------------------------
//  Plumbing
// ------------------------------------------------------------------

async function api(query, { method = 'GET', body } = {}) {
    let res;
    try {
        res = await fetch(`${API}?${query}`, {
            method,
            credentials: 'same-origin',
            headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
            body: body !== undefined ? JSON.stringify(body) : undefined,
        });
    } catch {
        return { ok: false, status: 0, data: { error: 'Could not reach the server. Check your connection and try again.' } };
    }
    const data = await res.json().catch(() => null);
    if (res.status === 401) showSignedOut();
    // A PHP fatal comes back as HTML with a 200: report it rather than hand callers an empty object.
    if (data === null) return { ok: false, status: res.status, data: { error: 'The server sent an unreadable response. Try again in a moment.' } };
    return { ok: res.ok, status: res.status, data };
}

/** Load every block module a lesson uses, then render synchronously. Only manifest types are ever imported. */
async function loadBlocks(types) {
    await Promise.all([...new Set(types)].map(async (type) => {
        if (!Object.prototype.hasOwnProperty.call(manifest.blocks, type) || loaded.has(type)) return;
        loaded.set(type, await import(`./blocks/${type}.js`));
    }));
}

function setCrumbs(items) {
    put(crumbsEl, h('ol', { class: 'crumbs' }, items.map((it, i) => {
        const last = i === items.length - 1;
        return h('li', { class: 'flex items-center gap-1.5 min-w-0' },
            i > 0 ? icon('fa-chevron-right', 'sep') : null,
            !last && it.href ? h('a', { href: it.href }, it.label) : h('span', { 'aria-current': 'page' }, it.label));
    })));
    document.title = items.length > 1 ? `${items[items.length - 1].label} | Language lessons` : 'Language lessons';
}

function renderTopRight() {
    put(topRight, 
        me?.can_author ? h('a', { href: '#/mine', class: 'btn btn-ghost btn-sm' }, icon('fa-pen-to-square'), h('span', {}, 'My lessons')) : null,
        me ? h('span', { class: 'hidden md:inline text-sm text-muted max-w-[12rem] truncate' }, me.user.name) : null,
    );
}

function page(...children) {
    return h('div', { class: 'mx-auto max-w-prose w-full px-4 sm:px-6 py-10 sm:py-14 screen-in' }, ...children);
}

function loadingView() {
    return page(
        h('div', { class: 'skeleton h-9 w-56' }),
        h('div', { class: 'mt-10 grid gap-3' }, [0, 1, 2].map(() => h('div', { class: 'skeleton h-16' }))),
        h('p', { class: 'sr-only', role: 'status' }, 'Loading'),
    );
}

function messageView({ title, text, actions = [] }) {
    return page(
        h('h1', { class: 'text-2xl font-semibold tracking-tight' }, title),
        h('p', { class: 'mt-3 text-muted max-w-[60ch]' }, text),
        actions.length ? h('div', { class: 'mt-6 flex flex-wrap gap-3' }, actions) : null,
    );
}

function showError(r, retry = () => render(parseRoute(location.hash))) {
    if (r.status === 401) return;
    put(app, messageView({
        title: 'This did not load',
        text: r.data?.error || 'Something went wrong on the server.',
        actions: [h('button', { type: 'button', class: 'btn btn-quiet', onclick: retry }, icon('fa-rotate-right'), 'Try again')],
    }));
}

function showSignedOut() {
    screenToken++;
    put(crumbsEl);
    put(topRight);
    put(app, messageView({
        title: 'Language lessons',
        text: 'Short lessons with a test at the end. Sign in with your account to read them.',
        actions: [h('a', { class: 'btn btn-primary', href: loginUrl(location.pathname + location.hash) }, 'Sign in')],
    }));
}

function rowLink(href, ...children) {
    return h('a', { href, class: 'row-link' }, ...children, icon('fa-chevron-right', 'row-chev'));
}

function avatar(name, url) {
    return h('span', { class: 'avatar', 'aria-hidden': 'true' },
        url ? h('img', { src: url, alt: '', referrerpolicy: 'no-referrer', loading: 'lazy' }) : (name || '?').trim().charAt(0).toUpperCase());
}

/** A language's flag, or its code in the same box. Decorative: the name always sits beside it. */
function flag(code, cls = '') {
    const src = languageFlag(code);
    return src
        ? h('img', { class: `flag ${cls}`, src, alt: '', 'aria-hidden': 'true', decoding: 'async' })
        : h('span', { class: `flag flag-code ${cls}`, 'aria-hidden': 'true' }, String(code || '?').toUpperCase());
}

/** The language learned, with the one it is taught in on its corner. */
function courseMark(lang, from, size = 'lg') {
    return h('span', { class: `course-mark course-mark-${size}`, 'aria-hidden': 'true' },
        flag(lang, 'flag-main'), flag(from, 'flag-from'));
}

/** "Slovenian", plus the native name in lighter type when it differs. */
function languageTitle(code, nativeClass) {
    const native = languageNative(code);
    return [languageName(code), native && native !== languageName(code) ? h('span', { class: nativeClass, lang: code }, native) : null];
}

async function copyText(text, button) {
    try {
        await navigator.clipboard.writeText(text);
    } catch {
        const ta = h('textarea', { class: 'sr-only' });
        ta.value = text;
        document.body.append(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
    }
    const label = button.lastChild;
    const before = label.textContent;
    label.textContent = 'Copied';
    setTimeout(() => { label.textContent = before; }, 1600);
}

function copyButton(text) {
    const btn = h('button', { type: 'button', class: 'btn btn-quiet btn-sm' }, icon('fa-regular fa-copy'), h('span', {}, 'Copy'));
    btn.addEventListener('click', () => copyText(typeof text === 'function' ? text() : text, btn));
    return btn;
}

// ------------------------------------------------------------------
//  Routing
// ------------------------------------------------------------------

function onRoute() {
    if (restoringHash) {
        restoringHash = false;
        return;
    }
    if (leaveGuard && leaveGuard() && location.hash !== currentHash) {
        if (!confirm('This lesson has unsaved changes. Leave without saving them?')) {
            restoringHash = true;
            location.hash = currentHash;
            return;
        }
    }
    currentHash = location.hash;
    render(parseRoute(location.hash));
}

async function render(route) {
    const token = ++screenToken;
    cleanups.forEach((fn) => fn());
    cleanups = [];
    leaveGuard = null;
    window.scrollTo(0, 0);
    put(app, loadingView());
    switch (route.screen) {
        case 'authors': return showAuthors(route, token);
        case 'lessons': return showLessons(route, token);
        case 'lesson': return showLesson(route, token);
        case 'mine': return showMine(route, token);
        default: return showLanguages(token);
    }
}

// ------------------------------------------------------------------
//  Index screens
// ------------------------------------------------------------------

async function showLanguages(token) {
    setCrumbs([{ label: 'Languages' }]);
    const r = await api('resource=languages');
    if (token !== screenToken) return;
    if (!r.ok) return showError(r);
    const list = r.data.languages;
    if (!list.length) {
        put(app, messageView({
            title: 'No lessons yet',
            text: me.can_author ? 'Nothing is published yet. Write the first lesson, or publish a draft you already have.' : 'Nothing is published yet. Check back soon.',
            actions: me.can_author ? [h('a', { href: '#/mine', class: 'btn btn-primary' }, 'Go to my lessons')] : [],
        }));
        return;
    }
    put(app, page(
        h('h1', { class: 'text-3xl font-semibold tracking-tight' }, 'Languages'),
        h('div', { class: 'rows mt-8' }, list.map((l) => rowLink(routeHash({ screen: 'authors', lang: l.code, from: l.from }),
            h('span', { class: 'pl-1 pr-2' }, courseMark(l.code, l.from)),
            h('div', { class: 'min-w-0 flex-1' },
                h('p', { class: 'text-lg font-semibold' }, languageTitle(l.code, 'ml-2 font-normal text-muted')),
                h('p', { class: 'text-sm text-muted tnum' },
                    h('span', { class: 'text-ink' }, `From ${languageName(l.from)}`),
                    ` · ${plural(l.lessons, 'lesson')} by ${plural(l.authors, 'author')}`))))),
    ));
}

/** The API query naming a course. */
function courseQuery(route) {
    return `lang=${encodeURIComponent(route.lang)}&from=${encodeURIComponent(route.from)}`;
}

function courseCrumb(route, linked = true) {
    return { label: courseName(route.lang, route.from), href: linked ? routeHash({ screen: 'authors', lang: route.lang, from: route.from }) : undefined };
}

async function showAuthors(route, token) {
    const name = courseName(route.lang, route.from);
    setCrumbs([{ label: 'Languages', href: '#/' }, courseCrumb(route, false)]);
    const r = await api(`resource=authors&${courseQuery(route)}`);
    if (token !== screenToken) return;
    if (!r.ok) return showError(r);
    const authors = r.data.authors;
    if (!authors.length) {
        put(app, messageView({ title: name, text: `Nothing is published in ${name} yet.`, actions: [h('a', { href: '#/', class: 'btn btn-quiet' }, 'All languages')] }));
        return;
    }
    put(app, page(
        h('div', { class: 'flex items-center gap-5' },
            h('span', { class: 'pl-1' }, courseMark(route.lang, route.from, 'xl')),
            h('div', { class: 'min-w-0' },
                h('h1', { class: 'text-3xl font-semibold tracking-tight' }, languageTitle(route.lang, 'ml-3 text-xl font-normal text-muted')),
                h('p', { class: 'mt-0.5 text-muted' }, `From ${languageName(route.from)}`))),
        h('h2', { class: 'mt-8 mb-3 text-sm font-semibold text-muted' }, 'Choose who you learn with'),
        h('div', { class: 'rows' }, authors.map((a) => rowLink(routeHash({ screen: 'lessons', lang: route.lang, from: route.from, author: a.username }),
            avatar(a.name, a.avatar_url),
            h('div', { class: 'min-w-0 flex-1' },
                h('p', { class: 'font-semibold truncate' }, a.name),
                h('p', { class: 'text-sm text-muted truncate' }, a.username)),
            h('span', { class: 'text-sm text-muted tnum' }, plural(a.lessons, 'lesson'))))),
    ));
}

function bestChip(best) {
    if (!best) return null;
    const full = best.score === best.total;
    return h('span', { class: `score-chip${full ? ' is-full' : ''}`, title: 'Your best result' },
        full ? icon('fa-check', 'mr-1') : null, `${best.score}/${best.total}`);
}

async function showLessons(route, token) {
    const langName = languageName(route.lang);
    const course = courseCrumb(route);
    setCrumbs([{ label: 'Languages', href: '#/' }, course, { label: route.author }]);
    const r = await api(`resource=lessons&${courseQuery(route)}&author=${encodeURIComponent(route.author)}`);
    if (token !== screenToken) return;
    if (r.status === 404) {
        put(app, messageView({ title: 'No lessons here', text: `${route.author} has no published lessons in ${course.label}.`, actions: [h('a', { href: course.href, class: 'btn btn-quiet' }, `All authors in ${course.label}`)] }));
        return;
    }
    if (!r.ok) return showError(r);
    const { author, lessons } = r.data;
    setCrumbs([{ label: 'Languages', href: '#/' }, course, { label: author.name }]);
    put(app, page(
        h('div', { class: 'flex items-center gap-4' },
            avatar(author.name, author.avatar_url),
            h('div', { class: 'min-w-0' },
                h('h1', { class: 'text-3xl font-semibold tracking-tight' }, `${langName} with ${author.name}`),
                h('p', { class: 'text-muted tnum' }, flag(route.from, 'mr-1.5'), `From ${languageName(route.from)} · ${plural(lessons.length, 'lesson')}`))),
        h('ol', { class: 'rows mt-8' }, lessons.map((l) => h('li', {}, rowLink(routeHash({ screen: 'lesson', lang: route.lang, from: route.from, author: route.author, slug: l.slug }),
            h('span', { class: 'w-8 shrink-0 text-lg text-faint tnum self-start pt-0.5' }, String(l.number)),
            h('div', { class: 'min-w-0 flex-1' },
                h('p', { class: 'text-lg font-semibold leading-snug' }, l.title),
                h('p', { class: 'mt-0.5 text-sm text-muted line-clamp-2' }, plainText(l.summary)),
                h('p', { class: 'mt-1.5 text-sm text-faint tnum' }, `${l.minutes} min · ${l.level}`)),
            bestChip(l.best))))),
    ));
}

// ------------------------------------------------------------------
//  The lesson
// ------------------------------------------------------------------

async function showLesson(route, token) {
    const course = courseCrumb(route);
    const lessonsHref = routeHash({ screen: 'lessons', lang: route.lang, from: route.from, author: route.author });
    setCrumbs([{ label: 'Languages', href: '#/' }, course, { label: route.author, href: lessonsHref }, { label: 'Lesson' }]);
    const r = await api(`resource=lesson&${courseQuery(route)}&author=${encodeURIComponent(route.author)}&slug=${encodeURIComponent(route.slug)}`);
    if (token !== screenToken) return;
    if (r.status === 404) {
        put(app, messageView({ title: 'This lesson is not here', text: 'It may have been unpublished or renamed.', actions: [h('a', { href: lessonsHref, class: 'btn btn-quiet' }, 'All lessons by this author')] }));
        return;
    }
    if (!r.ok) return showError(r);
    const { lesson, author, siblings } = r.data;
    const doc = lesson.doc;
    await loadBlocks([...doc.theory, ...doc.test].map((b) => b.type));
    if (token !== screenToken) return;
    setCrumbs([{ label: 'Languages', href: '#/' }, course, { label: author.name, href: lessonsHref }, { label: doc.title }]);

    const isMine = me.user.username && me.user.username.toLowerCase() === author.username.toLowerCase();
    const built = buildArticle(doc, {
        mode: 'read',
        author: author.name,
        best: lesson.best,
        editHref: isMine && me.can_author ? `#/mine/${lesson.id}` : null,
        onFinish: async (result) => {
            const res = await api(`resource=attempt&id=${lesson.id}`, { method: 'POST', body: result });
            return res.ok ? 'Saved to your results.' : 'Your result could not be saved this time.';
        },
    });

    const idx = siblings.findIndex((s) => s.slug === route.slug);
    const siblingLinks = (cls) => h('nav', { class: cls, 'aria-label': `Lessons by ${author.name}` }, siblings.map((s) =>
        h('a', { href: routeHash({ ...route, slug: s.slug }), 'aria-current': s.slug === route.slug ? 'page' : null },
            h('span', { class: 'num' }, String(s.number)),
            h('span', {}, s.title),
            s.best ? h('span', { class: 'best' }, `Best ${s.best.score}/${s.best.total}`) : null)));

    const picker = h('details', { class: 'lesson-picker mb-6 border border-line rounded-md' },
        h('summary', { class: 'flex items-center justify-between gap-3 px-4 py-3 text-sm' },
            h('span', {}, h('span', { class: 'text-muted' }, `Lesson ${idx + 1} of ${siblings.length} by `), author.name),
            icon('fa-chevron-down', 'picker-chev text-muted')),
        h('div', { class: 'px-2 pb-2' }, siblingLinks('rail-lessons')));

    const next = siblings[idx + 1];
    const nextLink = next ? h('a', {
        href: routeHash({ ...route, slug: next.slug }),
        class: 'mt-10 flex items-center justify-between gap-4 rounded-md border border-line px-5 py-4 no-underline hover:border-accent group',
    }, h('span', {}, h('span', { class: 'block text-sm text-muted' }, 'Next lesson'), h('span', { class: 'font-semibold' }, next.title)),
        icon('fa-arrow-right', 'text-muted group-hover:text-accent')) : null;

    const toc = [...tocFromTheory(doc.theory), { id: 'test-h', text: 'Test' }];
    const tocLinks = toc.map((t) => {
        const a = h('a', { href: location.hash, 'data-target': t.id }, t.text);
        a.addEventListener('click', (e) => {
            e.preventDefault();
            const target = document.getElementById(t.id);
            target?.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
            target?.focus({ preventScroll: true });
        });
        return a;
    });

    put(app, h('div', { class: 'lesson-grid screen-in' },
        h('aside', { class: 'rail rail-left' }, h('p', { class: 'rail-title' }, `Lessons by ${author.name}`), siblingLinks('rail-lessons')),
        h('article', { class: 'min-w-0' }, picker, built.article, nextLink),
        h('aside', { class: 'rail rail-right', 'aria-label': 'On this page' }, h('p', { class: 'rail-title' }, 'On this page'), h('nav', { class: 'toc' }, tocLinks)),
    ));
    watchToc(tocLinks);
}

/** Mark the section being read in the 'On this page' rail. */
function watchToc(links) {
    const targets = links.map((a) => document.getElementById(a.dataset.target)).filter(Boolean);
    if (!targets.length) return;
    let frame = 0;
    const update = () => {
        frame = 0;
        let current = targets[0].id;
        for (const t of targets) {
            if (t.getBoundingClientRect().top < window.innerHeight * 0.3) current = t.id;
        }
        links.forEach((a) => a.classList.toggle('is-current', a.dataset.target === current));
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(update); };
    addEventListener('scroll', onScroll, { passive: true });
    update();
    cleanups.push(() => removeEventListener('scroll', onScroll));
}

/**
 * The lesson as a reader sees it: header, theory, test. Also the author's preview,
 * where blocks with validation errors render as an error box instead.
 * @param {object} opts { mode: 'read'|'preview', author, best, editHref, errors: Map, onFinish }
 */
function buildArticle(doc, opts) {
    const ctx = { lang: doc.language, from: doc.from };
    const errors = opts.errors || new Map();
    const testBlocks = Array.isArray(doc.test) ? doc.test : [];
    const units = testBlocks.reduce((n, raw) => {
        const mod = loaded.get(raw?.type);
        if (!mod?.count || errors.has(`test[${testBlocks.indexOf(raw)}]`)) return n;
        try { return n + mod.count(withDefaults(raw, manifest)); } catch { return n; }
    }, 0);

    const facts = [
        doc.language && doc.from ? h('span', {}, flag(doc.language), courseName(doc.language, doc.from)) : null,
        doc.minutes ? h('span', {}, icon('fa-regular fa-clock'), `${doc.minutes} min`) : null,
        doc.level ? h('span', {}, icon('fa-solid fa-signal'), doc.level) : null,
        opts.author ? h('span', {}, icon('fa-regular fa-user'), opts.author) : null,
        units ? h('span', { class: 'tnum' }, icon('fa-solid fa-list-check'), `${units} answers in the test`) : null,
        opts.best ? h('span', { class: 'tnum' }, icon('fa-regular fa-circle-check'), `Your best ${opts.best.score}/${opts.best.total}`) : null,
        opts.editHref ? h('a', { href: opts.editHref, class: 'text-accent hover:underline' }, icon('fa-solid fa-pen'), 'Edit') : null,
    ];

    const header = h('header', { class: 'mb-10' },
        h('h1', { class: 'lesson-title' }, doc.title || 'Untitled lesson'),
        h('p', { class: 'facts mt-3' }, facts),
        doc.summary ? h('p', { class: 'lesson-summary mt-5' }, inlineText(doc.summary, ctx.lang)) : null,
        Array.isArray(doc.goals) && doc.goals.length ? h('div', { class: 'goals mt-6' },
            h('p', { class: 'text-sm font-semibold mb-1.5' }, 'After this lesson you can'),
            h('ul', { class: 'grid gap-1' }, doc.goals.map((g) => h('li', {}, icon('fa-solid fa-check'), h('span', {}, String(g)))))) : null,
    );

    const theory = h('div', { class: 'lesson' });
    (Array.isArray(doc.theory) ? doc.theory : []).forEach((raw, i) => {
        const key = `theory[${i}]`;
        if (errors.has(key)) return theory.append(blockErrorBox(key, errors.get(key)));
        try {
            theory.append(loaded.get(raw.type).render(withDefaults(raw, manifest), { ...ctx, index: i }));
        } catch (e) {
            if (opts.mode === 'preview') theory.append(blockErrorBox(key, [{ message: `could not be shown: ${e.message}` }]));
        }
    });

    const test = buildTest(doc, testBlocks, ctx, units, errors, opts);
    return { article: h('div', {}, header, theory, test) };
}

function blockErrorBox(key, list, title = `Block ${key} is not shown`) {
    return h('div', { class: 'block-error', role: 'note' },
        h('p', { class: 'font-semibold text-bad' }, icon('fa-solid fa-triangle-exclamation', 'mr-2'), title),
        h('ul', { class: 'mt-1' }, list.map((e) => h('li', {}, e.path ? h('code', {}, e.path) : null, e.path ? ' ' : null, e.message))));
}

function buildTest(doc, testBlocks, ctx, total, errors, opts) {
    const section = h('section', { class: 'test-section', 'aria-labelledby': 'test-h' },
        h('h2', { id: 'test-h', class: 'text-2xl font-semibold tracking-tight', tabindex: '-1' }, 'Test'),
        h('p', { class: 'mt-1 mb-8 text-muted' }, opts.mode === 'preview'
            ? `${plural(total, 'answer')}. Preview: results are not saved.`
            : `${plural(total, 'answer')}. Fill everything in, then check.`));

    const exercises = [];
    testBlocks.forEach((raw, j) => {
        const key = `test[${j}]`;
        if (errors.has(key)) return section.append(blockErrorBox(key, errors.get(key)));
        try {
            const block = withDefaults(raw, manifest);
            const mod = loaded.get(block.type);
            const mounted = mod.mount(block, { ...ctx, index: j, seed: `${doc.slug}:${j}` });
            section.append(h('div', { class: 'exercise' },
                h('h3', { class: 'exercise-prompt' }, h('span', {}, block.prompt), h('span', { class: 'count' }, plural(mod.count(block), 'answer'))),
                mounted.el));
            exercises.push({ block, mod, mounted });
        } catch (e) {
            if (opts.mode === 'preview') section.append(blockErrorBox(key, [{ message: `could not be shown: ${e.message}` }]));
        }
    });
    if (!exercises.length) return section;

    const slots = exercises.flatMap((x) => x.mounted.slots);
    const status = h('p', { class: 'text-sm text-muted tnum', 'aria-live': 'polite' });
    const checkBtn = h('button', { type: 'button', class: 'btn btn-primary' }, icon('fa-solid fa-check'), h('span', {}, 'Check answers'));
    const bar = h('div', { class: 'check-bar' }, h('div', { class: 'flex items-center justify-between gap-4' }, status, checkBtn));
    const result = h('div', { class: 'result', tabindex: '-1', hidden: true });
    section.append(bar, result);

    let confirmEmpty = false;
    let fresh = true;      // only a first, full try is saved; a retry of the misses is practice
    let units = [];

    const update = () => {
        const filled = slots.filter((s) => s.filled()).length;
        const empty = slots.length - filled;
        if (confirmEmpty && empty > 0) {
            status.textContent = `${plural(empty, 'answer')} still empty. ${empty === 1 ? 'It counts' : 'They count'} as wrong.`;
            checkBtn.lastChild.textContent = 'Check anyway';
        } else {
            confirmEmpty = false;
            status.textContent = `${filled} of ${slots.length} answered`;
            checkBtn.lastChild.textContent = 'Check answers';
        }
    };
    section.addEventListener('input', () => { confirmEmpty = false; update(); });
    section.addEventListener('change', () => { confirmEmpty = false; update(); });
    update();

    checkBtn.addEventListener('click', async () => {
        const empty = slots.filter((s) => !s.filled()).length;
        if (empty > 0 && !confirmEmpty) {
            confirmEmpty = true;
            update();
            return;
        }
        units = exercises.flatMap((x) => x.mod.grade(x.block, x.mounted.read()));
        slots.forEach((s, k) => { markSlot(s, units[k], ctx); s.lock(true); });
        const { correct, total: all } = tally([units]);
        const misses = all - correct;
        const savedNote = h('p', { class: 'mt-3 text-sm text-faint' });

        const retryBtn = misses ? h('button', { type: 'button', class: 'btn btn-primary' }, icon('fa-solid fa-rotate-left'), `Retry the ${misses === 1 ? 'one' : misses} I missed`) : null;
        const overBtn = h('button', { type: 'button', class: 'btn btn-quiet' }, 'Start over');
        put(result, 
            h('p', { class: 'result-score' }, String(correct), h('span', { class: 'of' }, ` / ${all}`)),
            h('div', { class: 'result-bar mt-4', role: 'img', 'aria-label': `${correct} of ${all} right` }, h('span', { style: `width:${(correct / all) * 100}%` })),
            h('p', { class: 'mt-4 text-lg' }, scoreMessage(correct, all)),
            h('div', { class: 'mt-5 flex flex-wrap gap-3' }, retryBtn, overBtn),
            savedNote);
        bar.hidden = true;
        result.hidden = false;
        result.focus({ preventScroll: true });
        result.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'center' });

        retryBtn?.addEventListener('click', () => {
            let first = null;
            slots.forEach((s, k) => {
                if (units[k]?.ok) return;
                s.clear();
                unmarkSlot(s);
                s.lock(false);
                first ??= s;
            });
            result.hidden = true;
            bar.hidden = false;
            update();
            first?.focus();
            first?.wrap.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'center' });
        });
        overBtn.addEventListener('click', () => {
            slots.forEach((s) => { s.clear(); unmarkSlot(s); s.lock(false); });
            fresh = true;
            result.hidden = true;
            bar.hidden = false;
            update();
            document.getElementById('test-h')?.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
        });

        if (fresh && opts.mode === 'read' && opts.onFinish) {
            fresh = false;
            savedNote.textContent = await opts.onFinish({ score: correct, total: all, answers: exercises.map((x) => x.mounted.read()) });
        } else if (opts.mode === 'read') {
            savedNote.textContent = 'Practice round: only your first try is saved.';
        }
    });
    return section;
}

function markSlot(slot, unit, ctx) {
    unmarkSlot(slot);
    if (!unit) return;
    const host = slot.feedbackHost;
    const isInline = host.tagName === 'SPAN';
    slot.wrap.classList.add(unit.ok ? 'is-ok' : 'is-bad', 'just-marked');
    const fb = h('span', { class: `fb ${unit.ok ? 'fb-ok' : 'fb-bad'}${isInline ? '' : ' fb-block'}` },
        icon(unit.ok ? 'fa-solid fa-check' : 'fa-solid fa-xmark'),
        h('span', { class: 'sr-only' }, unit.ok ? 'Correct.' : 'Not right.'));
    if (unit.ok && unit.note) fb.append(h('span', { class: 'fb-note' }, unit.note));
    else if (unit.ok && !isInline) fb.append(h('span', {}, 'Right'));
    if (!unit.ok) {
        fb.append(h('span', { class: 'fb-answer' },
            h('span', { class: isInline ? 'sr-only' : 'fb-label' }, unit.empty ? 'Answer: ' : 'Right answer: '),
            h('span', { lang: ctx.lang }, unit.expected)));
    }
    host.append(fb);
    slot.marks = [fb];
    if (unit.explain) {
        const ex = h('p', { class: 'fb-explain' }, inlineText(unit.explain, ctx.lang));
        host.append(ex);
        slot.marks.push(ex);
    }
}

function unmarkSlot(slot) {
    slot.wrap.classList.remove('is-ok', 'is-bad', 'just-marked');
    (slot.marks || []).forEach((m) => m.remove());
    slot.marks = [];
}

// ------------------------------------------------------------------
//  My lessons (authors)
// ------------------------------------------------------------------

async function showMine(route, token) {
    setCrumbs([{ label: 'Languages', href: '#/' }, { label: 'My lessons' }]);
    if (!me.can_author) {
        put(app, messageView({
            title: 'Writing lessons needs the author role',
            text: 'Ask the site owner to give your account the author role on Language. Reading lessons works without it.',
            actions: [h('a', { href: '#/', class: 'btn btn-quiet' }, 'Read lessons')],
        }));
        return;
    }
    const [list, tokens] = await Promise.all([api('resource=mine'), api('resource=tokens')]);
    if (token !== screenToken) return;
    if (!list.ok) return showError(list);

    let lesson = null;
    if (typeof route.id === 'number') {
        const r = await api(`resource=mine&id=${route.id}`);
        if (token !== screenToken) return;
        if (r.status === 404) {
            location.replace('#/mine');
            return;
        }
        if (!r.ok) return showError(r);
        lesson = r.data.lesson;
        await loadBlocks(allTypes(lesson.doc));
        if (token !== screenToken) return;
    }

    const panel = route.id === null ? guidePanel() : editorPanel(lesson);
    put(app, h('div', { class: 'mx-auto max-w-[90rem] px-4 sm:px-6 py-8 sm:py-10 grid gap-10 lg:grid-cols-[19rem_minmax(0,1fr)] screen-in' },
        h('aside', { class: 'grid gap-8 content-start' }, lessonList(list.data.lessons, route.id), aiAccess(tokens.ok ? tokens.data.tokens : [])),
        h('section', { class: 'min-w-0' }, panel)));
}

function allTypes(doc) {
    const blocks = [...(Array.isArray(doc?.theory) ? doc.theory : []), ...(Array.isArray(doc?.test) ? doc.test : [])];
    return blocks.map((b) => b?.type).filter((t) => typeof t === 'string');
}

const STATUS_LABEL = { draft: 'Draft', published: 'Live', changed: 'Live, edited' };

function statusPill(status) {
    return h('span', { class: `status status-${status}` }, STATUS_LABEL[status] || status);
}

function lessonList(lessons, currentId) {
    const byCourse = new Map();
    lessons.forEach((l) => {
        const key = `${l.language}-from-${l.from}`;
        byCourse.set(key, [...(byCourse.get(key) || []), l]);
    });
    return h('div', {},
        h('div', { class: 'flex items-center justify-between gap-3 mb-3' },
            h('h1', { class: 'text-xl font-semibold tracking-tight' }, 'My lessons'),
            h('a', { href: '#/mine/new', class: 'btn btn-primary btn-sm' }, icon('fa-solid fa-plus'), 'New lesson')),
        lessons.length ? null : h('p', { class: 'text-sm text-muted' }, 'No lessons yet. Start one, or let an AI save a draft here.'),
        [...byCourse.values()].map((items) => h('div', { class: 'mt-4' },
            h('h2', { class: 'flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted mb-1 px-3' },
                flag(items[0].language), courseName(items[0].language, items[0].from)),
            h('nav', { class: 'mine-list' }, items.map((l) => h('a', { href: `#/mine/${l.id}`, 'aria-current': l.id === currentId ? 'page' : null },
                h('span', { class: 'flex items-baseline gap-2' },
                    h('span', { class: 'text-faint tnum w-5 shrink-0' }, String(l.number)),
                    h('span', { class: 'font-medium min-w-0 truncate' }, l.title)),
                h('span', { class: 'flex flex-wrap items-center gap-2 mt-1 pl-7' },
                    statusPill(l.status),
                    l.source === 'mcp' ? h('span', { class: 'source-tag' }, icon('fa-solid fa-robot', 'mr-1'), 'from AI') : null,
                    l.attempts ? h('span', { class: 'source-tag tnum' }, plural(l.attempts, 'result')) : null)))))));
}

function aiAccess(tokens) {
    const list = h('ul', { class: 'grid gap-2 mt-3' });
    const fill = (items) => put(list, ...items.map((t) => {
        const revoke = h('button', { type: 'button', class: 'btn btn-danger btn-sm' }, 'Revoke');
        revoke.addEventListener('click', async () => {
            if (!confirm(`Revoke "${t.label}"? Any AI using it loses access at once.`)) return;
            const r = await api(`resource=tokens&id=${t.id}`, { method: 'DELETE' });
            if (r.ok) fill(items.filter((x) => x.id !== t.id));
        });
        return h('li', { class: 'flex items-center justify-between gap-2 text-sm' },
            h('span', { class: 'min-w-0' }, h('span', { class: 'block font-medium truncate' }, t.label),
                h('span', { class: 'block text-faint tnum' }, t.last_used_at ? `Last used ${formatDay(t.last_used_at)}` : 'Not used yet')),
            revoke);
    }));
    fill(tokens);

    const label = h('input', { class: 'field', id: 'tokenLabel', maxlength: '60', placeholder: 'e.g. Claude Code on my laptop', autocomplete: 'off' });
    const out = h('div', { 'aria-live': 'polite' });
    const create = h('button', { type: 'submit', class: 'btn btn-quiet' }, 'Create token');
    const form = h('form', { class: 'mt-4 grid gap-2' }, h('label', { class: 'field-label', for: 'tokenLabel' }, 'New token for'), label, create);
    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        create.disabled = true;
        const r = await api('resource=tokens', { method: 'POST', body: { label: label.value } });
        create.disabled = false;
        if (!r.ok) {
            put(out, h('p', { class: 'notice notice-bad mt-3' }, r.data.error || 'Could not create the token.'));
            return;
        }
        label.value = '';
        const command = `claude mcp add --transport http language ${MCP_URL} --header "Authorization: Bearer ${r.data.token}"`;
        put(out, h('div', { class: 'mt-4 grid gap-2' },
            h('p', { class: 'notice notice-warn' }, 'Copy it now. It is shown only this once.'),
            h('p', { class: 'secret' }, r.data.token), h('div', {}, copyButton(r.data.token)),
            h('p', { class: 'text-sm font-medium mt-2' }, 'Connect Claude Code with it'),
            h('p', { class: 'secret' }, command), h('div', {}, copyButton(command))));
        const refreshed = await api('resource=tokens');
        if (refreshed.ok) fill(refreshed.data.tokens);
    });

    return h('div', { class: 'border-t border-line pt-6' },
        h('h2', { class: 'font-semibold' }, 'AI access'),
        h('p', { class: 'text-sm text-muted mt-1' }, 'A token lets an AI assistant save drafts here. It can never publish: you read the draft and publish it yourself.'),
        list, form, out);
}

function guidePanel() {
    const prompt = 'Read the authoring guide, then my earlier Slovenian lessons. Write lesson 2 about <topic> for an English speaker who finished lesson 1. Validate it, save it as a draft, and give me the review link.';
    const step = (n, title, ...body) => h('li', { class: 'grid grid-cols-[2rem_1fr] gap-3' },
        h('span', { class: 'w-7 h-7 rounded-full bg-accent-soft text-accent grid place-items-center text-sm font-semibold tnum' }, String(n)),
        h('div', {}, h('p', { class: 'font-semibold' }, title), ...body));
    return h('div', { class: 'max-w-[46rem]' },
        h('h2', { class: 'text-2xl font-semibold tracking-tight' }, 'Writing a lesson with AI'),
        h('p', { class: 'mt-2 text-muted' }, 'Lessons are JSON documents. An AI writes them well once it has the rules, and every lesson passes the same checks before it is saved.'),
        h('h3', { class: 'mt-8 mb-4 font-semibold' }, 'With Claude Code, or any app that supports MCP'),
        h('ol', { class: 'grid gap-5' },
            step(1, 'Create a token', h('p', { class: 'text-sm text-muted mt-1' }, 'Under AI access, on the left. Copy the command it gives you.')),
            step(2, 'Run the command once', h('p', { class: 'text-sm text-muted mt-1' }, 'It connects Claude Code to this page. Restart Claude Code afterwards.')),
            step(3, 'Ask for the lesson', h('p', { class: 'secret mt-2' }, prompt), h('div', { class: 'mt-2' }, copyButton(prompt))),
            step(4, 'Review and publish', h('p', { class: 'text-sm text-muted mt-1' }, 'The draft appears in this list. Open it, read it in Preview, take the test yourself, then press Publish.'))),
        h('h3', { class: 'mt-10 mb-2 font-semibold' }, 'With any other chatbot'),
        h('p', { class: 'text-muted' }, 'Give it these two files and ask for the lesson as JSON. Then press New lesson and paste the answer.'),
        h('div', { class: 'mt-3 flex flex-wrap gap-3' },
            h('a', { class: 'btn btn-quiet btn-sm', href: 'AUTHORING.md', download: 'AUTHORING.md' }, icon('fa-regular fa-file-lines'), 'AUTHORING.md'),
            h('a', { class: 'btn btn-quiet btn-sm', href: 'components.json', download: 'components.json' }, icon('fa-regular fa-file-code'), 'components.json'),
            h('a', { class: 'btn btn-quiet btn-sm', href: 'examples/sl-biti.json', download: 'sl-biti.json' }, icon('fa-regular fa-file-code'), 'Example lesson')));
}

function editorPanel(lesson) {
    const isNew = lesson === null;
    let saved = isNew ? '' : JSON.stringify(lesson.doc, null, 2);
    let current = lesson;

    const textarea = h('textarea', { class: 'json-editor', spellcheck: 'false', 'aria-label': 'Lesson JSON', placeholder: 'Paste the lesson JSON here.' });
    textarea.value = saved;
    const problems = h('div', { class: 'mt-3', 'aria-live': 'polite' });
    const message = h('div', { 'aria-live': 'polite' });
    const titleEl = h('h2', { class: 'text-2xl font-semibold tracking-tight min-w-0 truncate' });
    const meta = h('div', { class: 'flex flex-wrap items-center gap-2 mt-1' });
    const saveBtn = h('button', { type: 'button', class: 'btn btn-primary' }, icon('fa-solid fa-floppy-disk'), h('span', {}, 'Save draft'));
    const publishBtn = h('button', { type: 'button', class: 'btn btn-quiet' }, icon('fa-solid fa-globe'), h('span', {}, 'Publish'));
    const unpublishBtn = h('button', { type: 'button', class: 'btn btn-ghost' }, 'Unpublish');
    const deleteBtn = h('button', { type: 'button', class: 'btn btn-danger' }, icon('fa-regular fa-trash-can'), 'Delete');
    const liveLink = h('a', { class: 'btn btn-ghost', target: '_self' }, icon('fa-solid fa-arrow-up-right-from-square'), 'View live');

    const isDirty = () => textarea.value.trim() !== saved.trim();
    leaveGuard = isDirty;
    const beforeUnload = (e) => { if (isDirty()) { e.preventDefault(); e.returnValue = ''; } };
    addEventListener('beforeunload', beforeUnload);
    cleanups.push(() => removeEventListener('beforeunload', beforeUnload));

    let parsed = { doc: null, error: null };
    let errors = [];
    const check = () => {
        parsed = parseLessonJson(textarea.value);
        errors = parsed.doc ? validateLesson(parsed.doc, manifest) : [];
        if (!textarea.value.trim()) put(problems);
        else if (parsed.error) put(problems, h('p', { class: 'notice notice-bad' }, parsed.error));
        else if (errors.length) {
            put(problems, 
                h('p', { class: 'text-sm font-semibold text-bad' }, icon('fa-solid fa-circle-exclamation', 'mr-1.5'), `${plural(errors.length, 'problem')} to fix before saving`),
                h('ul', { class: 'problems mt-1' }, errors.slice(0, 50).map((e) => h('li', {}, h('code', {}, e.path || '(lesson)'), h('span', {}, e.message)))));
        } else put(problems, h('p', { class: 'text-sm text-ok' }, icon('fa-solid fa-circle-check', 'mr-1.5'), 'Valid lesson.'));
        refresh();
    };

    const refresh = () => {
        const dirty = isDirty();
        titleEl.textContent = (parsed.doc && typeof parsed.doc.title === 'string' && parsed.doc.title) || current?.title || 'New lesson';
        put(meta, 
            current ? statusPill(current.status) : h('span', { class: 'status' }, 'Not saved'),
            current?.source === 'mcp' ? h('span', { class: 'source-tag' }, icon('fa-solid fa-robot', 'mr-1'), 'Last saved by an AI') : null,
            current ? h('span', { class: 'source-tag tnum' }, `Saved ${formatDay(current.draft_updated_at)}`) : null,
            dirty && !isNew ? h('span', { class: 'source-tag text-warn' }, 'Unsaved changes') : null);
        saveBtn.disabled = !dirty || !parsed.doc || errors.length > 0;
        const live = current && current.status !== 'draft';
        publishBtn.hidden = !current || current.status === 'published';
        publishBtn.disabled = dirty;
        publishBtn.title = dirty ? 'Save first, then publish what you saved.' : '';
        publishBtn.lastChild.textContent = current?.status === 'changed' ? 'Publish changes' : 'Publish';
        unpublishBtn.hidden = !live;
        deleteBtn.hidden = !current;
        liveLink.hidden = !live || !me.user.username;
        if (live && me.user.username) liveLink.href = routeHash({ screen: 'lesson', lang: current.language, from: current.from, author: me.user.username, slug: current.slug });
    };

    let timer = null;
    textarea.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(check, 250); });
    textarea.addEventListener('keydown', (e) => {
        if (e.key === 'Tab' && !e.shiftKey) {
            e.preventDefault();
            textarea.setRangeText('  ', textarea.selectionStart, textarea.selectionEnd, 'end');
        }
        if ((e.metaKey || e.ctrlKey) && e.key === 's') {
            e.preventDefault();
            if (!saveBtn.disabled) saveBtn.click();
        }
    });

    const say = (kind, text) => put(message, h('p', { class: `notice notice-${kind} mb-4` }, text));

    saveBtn.addEventListener('click', async () => {
        check();
        if (saveBtn.disabled) return;
        saveBtn.disabled = true;
        const r = isNew
            ? await api('resource=mine', { method: 'POST', body: { doc: parsed.doc } })
            : await api(`resource=mine&id=${current.id}`, { method: 'PUT', body: { doc: parsed.doc } });
        if (!r.ok) {
            const list = (r.data.errors || []).map((e) => `${e.path}: ${e.message}`).join('; ');
            say('bad', `${r.data.error || 'Could not save.'}${list ? ` ${list}` : ''}`);
            refresh();
            return;
        }
        current = r.data.lesson;
        saved = JSON.stringify(current.doc, null, 2);
        if (isNew) {
            leaveGuard = null;
            location.hash = `#/mine/${current.id}`;
            return;
        }
        textarea.value = saved;
        say('ok', current.status === 'changed' ? 'Saved. Learners still see the published version until you publish the changes.' : 'Saved.');
        check();
    });

    publishBtn.addEventListener('click', async () => {
        publishBtn.disabled = true;
        const r = await api(`resource=mine&id=${current.id}&action=publish`, { method: 'POST' });
        if (!r.ok) {
            say('bad', r.data.error || 'Could not publish.');
            refresh();
            return;
        }
        current = r.data.lesson;
        say('ok', 'Published. Learners can open it now.');
        refresh();
    });

    unpublishBtn.addEventListener('click', async () => {
        if (!confirm('Unpublish this lesson? Learners will no longer see it. Their results are kept.')) return;
        const r = await api(`resource=mine&id=${current.id}&action=unpublish`, { method: 'POST' });
        if (!r.ok) return say('bad', r.data.error || 'Could not unpublish.');
        current = r.data.lesson;
        say('ok', 'Unpublished. It is a draft again.');
        refresh();
    });

    deleteBtn.addEventListener('click', async () => {
        if (!confirm(`Delete "${current.title}" and every test result for it? This cannot be undone.`)) return;
        const r = await api(`resource=mine&id=${current.id}`, { method: 'DELETE' });
        if (!r.ok) return say('bad', r.data.error || 'Could not delete.');
        leaveGuard = null;
        location.hash = '#/mine';
    });

    // Tabs: the JSON, a preview exactly as learners see it, and who took the test.
    const panes = {
        json: h('div', {},
            isNew ? h('div', { class: 'mb-3 flex flex-wrap items-center gap-3 text-sm text-muted' },
                h('span', {}, 'Paste a lesson an AI wrote, or'),
                h('button', { type: 'button', class: 'btn btn-quiet btn-sm', onclick: async () => {
                    const ex = await fetch('examples/sl-biti.json').then((res) => res.text());
                    textarea.value = ex.trim();
                    check();
                } }, 'start from the example lesson')) : null,
            textarea, problems),
        preview: h('div', { class: 'max-w-[44rem]' }),
        results: h('div', {}),
    };
    const tabDefs = [['json', 'Lesson JSON'], ['preview', 'Preview'], ...(isNew ? [] : [['results', `Results${current.attempts ? ` (${current.attempts})` : ''}`]])];
    const tabButtons = tabDefs.map(([key, label]) => h('button', { type: 'button', role: 'tab', class: 'tab', 'aria-selected': key === 'json' ? 'true' : 'false', 'data-key': key }, label));
    const showTab = async (key) => {
        tabButtons.forEach((b) => b.setAttribute('aria-selected', String(b.dataset.key === key)));
        Object.entries(panes).forEach(([k, el]) => { el.hidden = k !== key; });
        if (key === 'preview') await renderPreview();
        if (key === 'results') await renderResults();
    };
    tabButtons.forEach((b) => b.addEventListener('click', () => showTab(b.dataset.key)));

    const renderPreview = async () => {
        check();
        if (!parsed.doc) {
            put(panes.preview, h('p', { class: 'notice notice-bad' }, parsed.error || 'Nothing to preview yet.'));
            return;
        }
        await loadBlocks(allTypes(parsed.doc));
        const byBlock = new Map();
        const top = [];
        errors.forEach((e) => {
            const key = errorBlockKey(e.path);
            if (key) byBlock.set(key, [...(byBlock.get(key) || []), e]);
            else top.push(e);
        });
        const { article } = buildArticle(parsed.doc, { mode: 'preview', author: me.user.name, errors: byBlock });
        put(panes.preview, 
            top.length ? h('div', { class: 'mb-6' }, blockErrorBox('', top, `${plural(top.length, 'problem')} in the lesson fields`)) : null,
            article);
    };

    const renderResults = async () => {
        put(panes.results, h('div', { class: 'skeleton h-24' }));
        const r = await api(`resource=results&id=${current.id}`);
        if (!r.ok) return put(panes.results, h('p', { class: 'notice notice-bad' }, r.data.error || 'Could not load results.'));
        const rows = r.data.results;
        if (!rows.length) return put(panes.results, h('p', { class: 'text-muted' }, 'Nobody has taken this test yet.'));
        put(panes.results, h('div', { class: 'table-wrap max-w-[40rem]' }, h('table', { class: 'lesson-table' },
            h('thead', {}, h('tr', {}, h('th', {}, 'Learner'), h('th', {}, 'Score'), h('th', {}, 'Date'))),
            h('tbody', {}, rows.map((x) => h('tr', {},
                h('td', {}, x.learner),
                h('td', { class: 'tnum' }, `${x.score}/${x.total}`),
                h('td', { class: 'tnum text-muted' }, formatDay(x.created_at))))))));
    };

    const usernameNotice = !me.user.username ? h('p', { class: 'notice notice-warn mb-4' },
        'Set a username on your ', h('a', { href: '../account/', class: 'underline' }, 'account page'), ' before publishing. It becomes part of the lesson address.') : null;

    check();
    Object.entries(panes).forEach(([k, el]) => { el.hidden = k !== 'json'; });
    return h('div', {},
        h('div', { class: 'flex flex-wrap items-start justify-between gap-4 mb-5' },
            h('div', { class: 'min-w-0' }, titleEl, meta),
            h('div', { class: 'flex flex-wrap gap-2' }, liveLink, deleteBtn, unpublishBtn, publishBtn, saveBtn)),
        usernameNotice, message,
        h('div', { class: 'tabs mb-5', role: 'tablist' }, tabButtons),
        panes.json, panes.preview, panes.results);
}

// ------------------------------------------------------------------
//  Boot
// ------------------------------------------------------------------

async function boot() {
    const r = await api('resource=me');
    if (r.status === 401) return;
    if (!r.ok) return showError(r, boot);
    me = r.data;
    try {
        manifest = await fetch('components.json').then((res) => res.json());
    } catch {
        return showError({ status: 0, data: { error: 'Could not load the lesson components.' } }, boot);
    }
    renderTopRight();
    addEventListener('hashchange', onRoute);
    onRoute();
}

boot();

// Shared DOM helpers for blocks/*.js. The underscore keeps this file out of the
// manifest parity test: it is not a component.
//
// Nothing here touches `document` at import time, so tests can import the
// blocks for their pure grade() and count() functions under plain Node.

import { parseInline, paragraphs, parseCloze } from '../logic.js';

/** Tiny element builder. Strings become text nodes, never HTML. */
export function h(tag, attrs = {}, ...children) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
        if (v === null || v === undefined || v === false) continue;
        if (k === 'class') el.className = v;
        else if (k === 'text') el.textContent = v;
        else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
        else el.setAttribute(k, v === true ? '' : String(v));
    }
    append(el, children);
    return el;
}

function append(el, children) {
    for (const c of children.flat(Infinity)) {
        if (c === null || c === undefined || c === false) continue;
        el.append(c instanceof Node ? c : document.createTextNode(String(c)));
    }
}

/** Inline markup to DOM. `term` spans carry the target language. */
export function inline(src, lang) {
    const frag = document.createDocumentFragment();
    const build = (nodes, into) => {
        for (const n of nodes) {
            if (n.type === 'text') into.append(document.createTextNode(n.text));
            else if (n.type === 'term') into.append(h('span', { class: 'term', lang }, n.text));
            else {
                const el = h(n.type === 'strong' ? 'strong' : 'em');
                build(n.children, el);
                into.append(el);
            }
        }
    };
    build(parseInline(src), frag);
    return frag;
}

/** A text field as one or more <p>. */
export function prose(src, lang, cls = '') {
    return paragraphs(src).map((p) => {
        const el = h('p', { class: cls || null });
        const lines = p.split('\n');
        lines.forEach((line, i) => {
            if (i > 0) el.append(h('br'));
            el.append(inline(line, lang));
        });
        return el;
    });
}

/** Font Awesome icon, hidden from assistive tech (the words beside it carry the meaning). */
export function icon(name, cls = '') {
    const style = /\bfa-(solid|regular|brands)\b/.test(name) ? '' : 'fa-solid ';
    return h('i', { class: `${style}${name} ${cls}`.trim(), 'aria-hidden': 'true' });
}

let uid = 0;
export function nextId(prefix = 'x') {
    uid += 1;
    return `${prefix}-${uid}`;
}

/** A text input sized to its expected answer, for blanks inside a sentence. */
export function blankInput({ lang, answers, label }) {
    const longest = Math.max(...answers.map((a) => [...a].length), 3);
    return h('input', {
        type: 'text',
        class: 'blank',
        lang,
        autocomplete: 'off',
        autocapitalize: 'off',
        autocorrect: 'off',
        spellcheck: 'false',
        'aria-label': label,
        style: `--w:${Math.min(longest + 2, 28)}ch`,
    });
}

/**
 * A graded answer on screen. The page marks slots in the same order grade()
 * returns units, so a block's slots and its grade() must walk the content in
 * the same order.
 * @param {HTMLElement} wrap   gets is-ok / is-bad and the feedback after it
 * @param {object} io          { clear(), lock(on) }
 * @param {HTMLElement} [feedbackHost] where the feedback line goes (default: inside wrap)
 */
export function slot(wrap, io, feedbackHost = null) {
    return { wrap, feedbackHost: feedbackHost || wrap, ...io };
}

/**
 * Render a cloze string with inputs in place of its blanks.
 * @returns {{nodes: Node[], slots: object[], read: () => string[]}}
 */
export function clozeLine(src, lang, labelPrefix) {
    const { segments } = parseCloze(src);
    const nodes = [];
    const inputs = [];
    const slots = [];
    let n = 0;
    for (const seg of segments) {
        if (seg.text !== undefined) {
            nodes.push(inline(seg.text, lang));
            continue;
        }
        n += 1;
        const input = blankInput({ lang, answers: seg.answers, label: `${labelPrefix}, blank ${n}` });
        const wrap = h('span', { class: 'blank-wrap' }, input);
        inputs.push(input);
        slots.push(slot(wrap, {
            clear() { input.value = ''; },
            lock(on) { input.readOnly = on; },
            focus() { input.focus(); },
            filled: () => input.value.trim() !== '',
        }));
        nodes.push(wrap);
    }
    return { nodes, slots, read: () => inputs.map((i) => i.value) };
}

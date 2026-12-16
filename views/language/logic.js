// DOM-free decisions for views/language. Imported by the page, by every
// blocks/<type>.js, and by tests/language-logic.test.mjs.
//
// The lesson validator here walks components.json, exactly like the PHP one in
// app/services/language-lesson-service.php. Both run the shared cases in
// tests/fixtures/language-cases.json, so they cannot drift apart silently.

// ------------------------------------------------------------------
//  Languages
// ------------------------------------------------------------------

/**
 * Names for the codes a lesson can carry. An unknown code still works, it just shows as the code.
 * `flag` names a file in flags/ (a country code, since a language has no flag of its own; English
 * takes the British one by convention). A language without one shows its code in the flag's place.
 */
export const LANGUAGES = {
    sl: { name: 'Slovenian', native: 'Slovenščina', flag: 'si' },
    en: { name: 'English', native: 'English', flag: 'gb' },
    de: { name: 'German', native: 'Deutsch', flag: 'de' },
    hr: { name: 'Croatian', native: 'Hrvatski', flag: 'hr' },
    sr: { name: 'Serbian', native: 'Srpski', flag: 'rs' },
    bs: { name: 'Bosnian', native: 'Bosanski', flag: 'ba' },
    it: { name: 'Italian', native: 'Italiano', flag: 'it' },
    fr: { name: 'French', native: 'Français', flag: 'fr' },
    es: { name: 'Spanish', native: 'Español', flag: 'es' },
    pt: { name: 'Portuguese', native: 'Português', flag: 'pt' },
    nl: { name: 'Dutch', native: 'Nederlands', flag: 'nl' },
    pl: { name: 'Polish', native: 'Polski', flag: 'pl' },
    cs: { name: 'Czech', native: 'Čeština', flag: 'cz' },
    sk: { name: 'Slovak', native: 'Slovenčina', flag: 'sk' },
    hu: { name: 'Hungarian', native: 'Magyar', flag: 'hu' },
    ru: { name: 'Russian', native: 'Русский', flag: 'ru' },
    uk: { name: 'Ukrainian', native: 'Українська', flag: 'ua' },
    bg: { name: 'Bulgarian', native: 'Български', flag: 'bg' },
    mk: { name: 'Macedonian', native: 'Македонски', flag: 'mk' },
    el: { name: 'Greek', native: 'Ελληνικά', flag: 'gr' },
    tr: { name: 'Turkish', native: 'Türkçe', flag: 'tr' },
    sv: { name: 'Swedish', native: 'Svenska', flag: 'se' },
    no: { name: 'Norwegian', native: 'Norsk', flag: 'no' },
    da: { name: 'Danish', native: 'Dansk', flag: 'dk' },
    fi: { name: 'Finnish', native: 'Suomi', flag: 'fi' },
    ja: { name: 'Japanese', native: '日本語', flag: 'jp' },
    zh: { name: 'Chinese', native: '中文', flag: 'cn' },
    ko: { name: 'Korean', native: '한국어', flag: 'kr' },
};

export function languageName(code) {
    return LANGUAGES[code]?.name ?? String(code || '').toUpperCase();
}

export function languageNative(code) {
    return LANGUAGES[code]?.native ?? '';
}

/** Path of the language's flag, relative to the page, or null when it has none. */
export function languageFlag(code) {
    const flag = LANGUAGES[code]?.flag;
    return flag ? `flags/${flag}.svg` : null;
}

/** A course is a language taught through another: "Slovenian from English". */
export function courseName(lang, from) {
    return `${languageName(lang)} from ${languageName(from)}`;
}

// ------------------------------------------------------------------
//  Inline markup: **bold**, *italic*, `term`
// ------------------------------------------------------------------

const INLINE = /(`[^`\n]+`|\*\*[^*\n]+?\*\*|\*[^*\n]+?\*)/;

/**
 * Parse inline markup into a tree the page turns into DOM nodes with
 * textContent. Never HTML: an AI-written lesson is untrusted input.
 * Unclosed markers stay literal text.
 * @returns {Array<{type:'text'|'term', text:string} | {type:'strong'|'em', children:Array}>}
 */
export function parseInline(src) {
    const out = [];
    const parts = String(src ?? '').split(INLINE);
    for (const part of parts) {
        if (part === '') continue;
        if (part.length > 2 && part.startsWith('`') && part.endsWith('`')) {
            out.push({ type: 'term', text: part.slice(1, -1) });
        } else if (part.length > 4 && part.startsWith('**') && part.endsWith('**')) {
            out.push({ type: 'strong', children: parseInline(part.slice(2, -2)) });
        } else if (part.length > 2 && part.startsWith('*') && part.endsWith('*') && !part.startsWith('**')) {
            out.push({ type: 'em', children: parseInline(part.slice(1, -1)) });
        } else {
            const last = out[out.length - 1];
            if (last && last.type === 'text') last.text += part;
            else out.push({ type: 'text', text: part });
        }
    }
    return out;
}

/** Split a text field into paragraphs on blank lines. */
export function paragraphs(src) {
    return String(src ?? '')
        .split(/\n[ \t]*\n/)
        .map((p) => p.trim())
        .filter((p) => p !== '');
}

/** Visible text of inline markup, for aria labels and length estimates. */
export function plainText(src) {
    const walk = (nodes) => nodes.map((n) => (n.children ? walk(n.children) : n.text)).join('');
    return walk(parseInline(src));
}

// ------------------------------------------------------------------
//  Cloze: 'Jaz [sem] doma.'   Choice text: 'Ona {*je|sta|so} doma.'
// ------------------------------------------------------------------

/**
 * @returns {{segments: Array<{text:string}|{answers:string[]}>, blanks:number, error:string|null}}
 */
export function parseCloze(src) {
    const s = String(src ?? '');
    const segments = [];
    let buf = '';
    let blanks = 0;
    for (let i = 0; i < s.length; i++) {
        const ch = s[i];
        if (ch === ']') return { segments, blanks, error: "a ']' with no '[' before it" };
        if (ch !== '[') { buf += ch; continue; }
        const end = s.indexOf(']', i + 1);
        if (end === -1) return { segments, blanks, error: "a '[' that is never closed" };
        const inner = s.slice(i + 1, end);
        if (inner.includes('[')) return { segments, blanks, error: "a '[' inside another blank" };
        const answers = inner.split('|').map((a) => a.trim());
        if (answers.some((a) => a === '')) return { segments, blanks, error: `an empty answer in [${inner}]` };
        if (buf) segments.push({ text: buf });
        buf = '';
        segments.push({ answers });
        blanks++;
        i = end;
    }
    if (buf) segments.push({ text: buf });
    return { segments, blanks, error: null };
}

/**
 * @returns {{segments: Array<{text:string}|{options:string[], correct:number}>, groups:number, error:string|null}}
 */
export function parseChoiceText(src) {
    const s = String(src ?? '');
    const segments = [];
    let buf = '';
    let groups = 0;
    for (let i = 0; i < s.length; i++) {
        const ch = s[i];
        if (ch === '}') return { segments, groups, error: "a '}' with no '{' before it" };
        if (ch !== '{') { buf += ch; continue; }
        const end = s.indexOf('}', i + 1);
        if (end === -1) return { segments, groups, error: "a '{' that is never closed" };
        const inner = s.slice(i + 1, end);
        if (inner.includes('{')) return { segments, groups, error: "a '{' inside another group" };
        const raw = inner.split('|').map((o) => o.trim());
        if (raw.length < 2) return { segments, groups, error: `{${inner}} needs at least two options` };
        const starred = raw.filter((o) => o.startsWith('*')).length;
        if (starred !== 1) return { segments, groups, error: `{${inner}} needs exactly one option starred with *, found ${starred}` };
        const options = raw.map((o) => (o.startsWith('*') ? o.slice(1).trim() : o));
        if (options.some((o) => o === '')) return { segments, groups, error: `an empty option in {${inner}}` };
        if (buf) segments.push({ text: buf });
        buf = '';
        segments.push({ options, correct: raw.findIndex((o) => o.startsWith('*')) });
        groups++;
        i = end;
    }
    if (buf) segments.push({ text: buf });
    return { segments, groups, error: null };
}

// ------------------------------------------------------------------
//  Checking a typed answer
// ------------------------------------------------------------------

const PUNCT = /[.,!?;:…"“”„«»()¿¡]/g;

/** Case, spacing and punctuation never decide whether an answer is right. */
export function normalizeAnswer(s) {
    return String(s ?? '')
        .normalize('NFC')
        .toLowerCase()
        .replace(/[’‘`´]/g, "'")
        .replace(PUNCT, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

/** č→c, š→s, ž→z and every other accent stripped. For keyboards without the letters. */
export function foldDiacritics(s) {
    return String(s ?? '')
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .replace(/đ/g, 'd').replace(/Đ/g, 'D')
        .replace(/ł/g, 'l').replace(/Ł/g, 'L')
        .normalize('NFC');
}

/**
 * @param {string} given
 * @param {string[]} accepted
 * @param {{strict?: boolean}} [opts]
 * @returns {{ok:boolean, empty:boolean, expected:string, note:string|null}}
 *   expected is the accepted answer to show: the one matched, or the first.
 *   note is set when the answer only matched with the accents folded away.
 */
export function checkAnswer(given, accepted, { strict = false } = {}) {
    const g = normalizeAnswer(given);
    const list = (accepted || []).map(String);
    if (g === '') return { ok: false, empty: true, expected: list[0] ?? '', note: null };
    for (const a of list) {
        if (normalizeAnswer(a) === g) return { ok: true, empty: false, expected: a, note: null };
    }
    if (!strict) {
        const fg = foldDiacritics(g);
        for (const a of list) {
            if (foldDiacritics(normalizeAnswer(a)) === fg) {
                return { ok: true, empty: false, expected: a, note: `Spelled ${a}` };
            }
        }
    }
    return { ok: false, empty: false, expected: list[0] ?? '', note: null };
}

// ------------------------------------------------------------------
//  Stable shuffle, so options do not jump around between visits
// ------------------------------------------------------------------

function hashString(s) {
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 0x01000193);
    }
    return h >>> 0;
}

export function seededShuffle(items, seed) {
    const out = items.slice();
    let a = hashString(String(seed));
    const rand = () => {
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
}

// ------------------------------------------------------------------
//  Validation against components.json
// ------------------------------------------------------------------

export const MAX_DOC_BYTES = 200_000;

const DEFAULT_MAX = { string: 200, text: 2000, cloze: 2000, choice_text: 2000 };

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const charLength = (s) => [...s].length;
const fieldPath = (path, key) => (path ? `${path}.${key}` : key);

/**
 * Validate a whole lesson document.
 * @returns {Array<{path:string, message:string}>} empty when the lesson is valid
 */
export function validateLesson(doc, manifest) {
    const errors = [];
    if (!isObject(doc)) {
        errors.push({ path: '', message: 'the lesson must be a JSON object' });
        return errors;
    }
    validateFields(doc, manifest.lesson.fields, '', errors, manifest, []);
    return errors;
}

/** Validate one block on its own, e.g. a component's example. */
export function validateBlock(block, manifest, kind = null, path = 'block') {
    const errors = [];
    validateValue(block, { type: 'block', kind }, path, errors, manifest, null);
    return errors;
}

function validateFields(obj, fields, path, errors, manifest, ignore) {
    for (const key of Object.keys(obj)) {
        if (ignore.includes(key)) continue;
        if (!Object.prototype.hasOwnProperty.call(fields, key)) {
            errors.push({ path: fieldPath(path, key), message: `unknown field "${key}". Allowed: ${Object.keys(fields).join(', ')}` });
        }
    }
    for (const [key, spec] of Object.entries(fields)) {
        const p = fieldPath(path, key);
        if (!Object.prototype.hasOwnProperty.call(obj, key) || obj[key] === null) {
            if (spec.required) errors.push({ path: p, message: 'is required' });
            continue;
        }
        validateValue(obj[key], spec, p, errors, manifest, obj);
    }
}

function validateValue(value, spec, path, errors, manifest, parent) {
    const err = (message) => errors.push({ path, message });
    switch (spec.type) {
        case 'string':
        case 'text':
        case 'cloze':
        case 'choice_text': {
            if (typeof value !== 'string') return err('must be a string');
            if (spec.type === 'string' && /[\r\n]/.test(value)) return err('must be a single line');
            const max = spec.max ?? DEFAULT_MAX[spec.type];
            const len = charLength(value);
            if (len > max) return err(`must be at most ${max} characters (got ${len})`);
            if (spec.min !== undefined && len < spec.min) return err(`must be at least ${spec.min} characters`);
            if (spec.required && value.trim() === '') return err('must not be empty');
            if (spec.pattern && !new RegExp(spec.pattern).test(value)) return err(`must match ${spec.pattern}`);
            if (spec.type === 'cloze') {
                const c = parseCloze(value);
                if (c.error) return err(`has ${c.error}`);
                if (spec.blanks !== 'optional' && c.blanks === 0) return err('needs at least one [answer] blank');
            }
            if (spec.type === 'choice_text') {
                const c = parseChoiceText(value);
                if (c.error) return err(`has ${c.error}`);
                if (c.groups === 0) return err('needs at least one {*right|wrong} group');
            }
            return;
        }
        case 'int': {
            if (typeof value !== 'number' || !Number.isInteger(value)) return err('must be a whole number');
            if (spec.min !== undefined && value < spec.min) return err(`must be at least ${spec.min}`);
            if (spec.max !== undefined && value > spec.max) return err(`must be at most ${spec.max}`);
            return;
        }
        case 'bool':
            if (typeof value !== 'boolean') err('must be true or false');
            return;
        case 'enum':
            if (!spec.values.includes(value)) err(`must be one of ${spec.values.map((v) => JSON.stringify(v)).join(', ')}`);
            return;
        case 'list': {
            if (!Array.isArray(value)) return err('must be a list');
            if (spec.min !== undefined && value.length < spec.min) return err(`needs at least ${spec.min} item${spec.min === 1 ? '' : 's'}`);
            if (spec.max !== undefined && value.length > spec.max) return err(`allows at most ${spec.max} items (got ${value.length})`);
            const width = spec.row_width && parent && Array.isArray(parent[spec.row_width]) ? parent[spec.row_width].length : null;
            value.forEach((item, i) => {
                const p = `${path}[${i}]`;
                if (width !== null && Array.isArray(item) && item.length !== width) {
                    errors.push({ path: p, message: `has ${item.length} cells but ${spec.row_width} has ${width}` });
                    return;
                }
                validateValue(item, spec.of, p, errors, manifest, value);
            });
            return;
        }
        case 'object':
            if (!isObject(value)) return err('must be an object');
            validateFields(value, spec.fields, path, errors, manifest, []);
            return;
        case 'block': {
            if (!isObject(value)) return err('must be an object with a "type"');
            const type = value.type;
            const def = typeof type === 'string' && Object.prototype.hasOwnProperty.call(manifest.blocks, type)
                ? manifest.blocks[type] : null;
            const allowed = Object.entries(manifest.blocks)
                .filter(([, d]) => !spec.kind || d.kind === spec.kind)
                .map(([t]) => t);
            if (typeof type !== 'string') return errors.push({ path: fieldPath(path, 'type'), message: `is required. Use one of: ${allowed.join(', ')}` });
            if (!def) return errors.push({ path: fieldPath(path, 'type'), message: `unknown block type "${type}". Use one of: ${allowed.join(', ')}` });
            if (spec.kind && def.kind !== spec.kind) {
                return errors.push({ path: fieldPath(path, 'type'), message: `"${type}" is a ${def.kind} block and cannot go here. Use one of: ${allowed.join(', ')}` });
            }
            const before = errors.length;
            validateFields(value, def.fields, path, errors, manifest, ['type']);
            if (def.min_blanks && errors.length === before && countBlanks(value, def.fields) < def.min_blanks) {
                err(`needs at least ${def.min_blanks} [answer] blank`);
            }
            return;
        }
        default:
            err(`has an unknown field type "${spec.type}" in components.json`);
    }
}

/** Number of cloze blanks across a block's fields, nested lists included. */
function countBlanks(value, fields) {
    let n = 0;
    const walk = (v, spec) => {
        if (v === null || v === undefined || !spec) return;
        if (spec.type === 'cloze' && typeof v === 'string') n += parseCloze(v).blanks;
        else if (spec.type === 'list' && Array.isArray(v)) v.forEach((x) => walk(x, spec.of));
        else if (spec.type === 'object' && isObject(v)) Object.entries(spec.fields).forEach(([k, s]) => walk(v[k], s));
    };
    Object.entries(fields).forEach(([k, s]) => walk(value[k], s));
    return n;
}

/** Fill a block's missing optional fields with the manifest defaults. */
export function withDefaults(block, manifest) {
    const def = manifest.blocks[block.type];
    if (!def) return block;
    const out = { ...block };
    for (const [key, spec] of Object.entries(def.fields)) {
        if ((out[key] === undefined || out[key] === null) && spec.default !== undefined) out[key] = spec.default;
    }
    if (def.kind === 'exercise' && !out.prompt) out.prompt = def.default_prompt;
    return out;
}

/** The first path segment of an error, e.g. 'test[2]', to pin it to a block. */
export function errorBlockKey(path) {
    const m = /^(theory|test)\[(\d+)\]/.exec(path || '');
    return m ? `${m[1]}[${m[2]}]` : null;
}

// ------------------------------------------------------------------
//  Lesson reading helpers
// ------------------------------------------------------------------

/** Level 2 headings, for the 'On this page' rail. Ids come from the block index so they are unique. */
export function tocFromTheory(theory) {
    return (theory || [])
        .map((b, i) => ({ b, i }))
        .filter(({ b }) => b && b.type === 'heading' && (b.level ?? 2) === 2)
        .map(({ b, i }) => ({ id: `s-${i}`, text: b.text }));
}

/** Total score across graded blocks: [{ok}] per answer. */
export function tally(resultsByBlock) {
    let correct = 0;
    let total = 0;
    for (const units of resultsByBlock) {
        for (const u of units) {
            total++;
            if (u.ok) correct++;
        }
    }
    return { correct, total };
}

/** A sentence about a finished test, not a grade. */
export function scoreMessage(correct, total) {
    if (total === 0) return '';
    if (correct === total) return 'Everything right.';
    const share = correct / total;
    if (share >= 0.8) return 'Nearly there. Look at the red ones, then try those again.';
    if (share >= 0.5) return 'Good start. Read the theory above the red ones once more.';
    return 'Worth another read of the theory before the next try.';
}

export function lessonFacts(lesson, { author, units } = {}) {
    const facts = [`${lesson.minutes} min`, lesson.level];
    if (author) facts.push(`by ${author}`);
    if (units) facts.push(`${units} answers in the test`);
    return facts;
}

// ------------------------------------------------------------------
//  Routes: #/  #/sl-from-en  #/sl-from-en/author  #/sl-from-en/author/slug
//          #/mine  #/mine/12
//  A course is the pair: the language learned, then the one it is taught in.
// ------------------------------------------------------------------

const SEG_COURSE = /^([a-z]{2,3})-from-([a-z]{2,3})$/;
const SEG_AUTHOR = /^[A-Za-z0-9._-]{3,32}$/;
const SEG_SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export function parseRoute(hash) {
    const parts = String(hash || '')
        .replace(/^#\/?/, '')
        .split('/')
        .filter(Boolean)
        .map((p) => { try { return decodeURIComponent(p); } catch { return ''; } });
    if (parts[0] === 'mine') {
        const id = parts[1] && /^\d+$/.test(parts[1]) ? Number(parts[1]) : null;
        if (parts[1] === 'new') return { screen: 'mine', id: 'new' };
        return { screen: 'mine', id };
    }
    const [course, author, slug] = parts;
    const pair = course ? SEG_COURSE.exec(course) : null;
    if (!pair) return { screen: 'languages' };
    const [, lang, from] = pair;
    if (!author || !SEG_AUTHOR.test(author)) return { screen: 'authors', lang, from };
    if (!slug || !SEG_SLUG.test(slug)) return { screen: 'lessons', lang, from, author };
    return { screen: 'lesson', lang, from, author, slug };
}

export function routeHash(route) {
    const enc = encodeURIComponent;
    const course = () => `#/${enc(route.lang)}-from-${enc(route.from)}`;
    switch (route.screen) {
        case 'mine': return route.id ? `#/mine/${route.id}` : '#/mine';
        case 'authors': return course();
        case 'lessons': return `${course()}/${enc(route.author)}`;
        case 'lesson': return `${course()}/${enc(route.author)}/${enc(route.slug)}`;
        default: return '#/';
    }
}

/** Parse pasted lesson JSON, reporting the line of a syntax error when the engine says where. */
export function parseLessonJson(src) {
    const text = String(src ?? '').trim();
    if (text === '') return { doc: null, error: 'Paste a lesson first.' };
    try {
        return { doc: JSON.parse(text), error: null };
    } catch (e) {
        const m = /position (\d+)/.exec(e.message);
        if (m) {
            const line = text.slice(0, Number(m[1])).split('\n').length;
            return { doc: null, error: `This is not valid JSON (line ${line}): ${e.message}` };
        }
        return { doc: null, error: `This is not valid JSON: ${e.message}` };
    }
}

/** dd.mm.yyyy for a MySQL DATETIME, per the site's day-first rule. */
export function formatDay(mysqlDateTime) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(mysqlDateTime || ''));
    return m ? `${m[3]}.${m[2]}.${m[1]}` : '';
}

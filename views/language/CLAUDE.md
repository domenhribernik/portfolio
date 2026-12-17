# views/language

Public project (registered in `project-data.js`, crawlable, though every lesson sits
behind a sign-in): lessons grouped course → author → lesson, each one
theory then a self-checked test. A **course** is a pair, the language learned taught
through another ("Slovenian from English", the document's `language` and `from`), so the
same slug can exist once per course. Reading needs a sign-in; writing needs the `author` role
on the `language` project. Lessons are written by AI against
[components.json](components.json) and [AUTHORING.md](AUTHORING.md), and arrive either
pasted into the page or through the MCP endpoint
[app/proxys/language-mcp.php](../../app/proxys/language-mcp.php).

## Adding a component (the whole point of the design)

[components.json](components.json) is the single source of truth. The page renders from
it, **both** validators walk it (JS in [logic.js](logic.js), PHP in
[language-lesson-service.php](../../app/services/language-lesson-service.php)), and the AI
reads it through `get_authoring_guide`. A new block is two steps:

1. An entry under `blocks`: `kind` (`theory` or `exercise`), `summary`, `fields` built
   from the existing `field_types`, `rules` (plain sentences an AI will follow), an
   `example`, and for exercises a `default_prompt`.
2. `blocks/<type>.js`, named exactly like the key.
   - Theory: `render(block, ctx)` returns an element. `ctx` is `{lang, from, index}`.
   - Exercise: `mount(block, ctx)` returns `{el, slots, read}`, plus a **pure**
     `grade(block, response)` returning one unit per answer (`{ok, empty, expected,
     note, explain?}`) and `count(block)`. `slots[i]` and `grade(...)[i]` describe the
     same answer, in the same order; the page marks slot *i* with unit *i*.

Then mention it in [examples/sl-biti.json](examples/sl-biti.json):
`tests/language-components.test.mjs` fails until Lesson 1 uses every component, and that
lesson is the example the AI copies. The AI needs nothing else; it learns the block from
the manifest on its next `get_authoring_guide` call.

A new **field type** is the expensive change: it needs code in both validators and a case
in `tests/fixtures/language-cases.json`, which both validator suites run.

## Gotchas

- **Routes are hashes** (`#/sl-from-en/<author>/<slug>`), not query strings, because
  `components/back-link.js` only tracks `hashchange` depth. So an in-page link can never be
  a `#id` anchor (it would be read as a route): the table of contents scrolls with
  `scrollIntoView`.
- **Lesson text is never HTML.** `**bold**`, `*italic*` and `` `term` `` are tokenized in
  `parseInline()` and built with `textContent`. An AI-written document is untrusted input;
  keep it that way in any new block.
- **Mount children with `put()`, not `replaceChildren()`.** The DOM stringifies a `null`
  child, so a conditional child printed the word "null" on screen. `put()` drops
  `null`/`false`.
- **Draft and live are two columns.** Saving (page or MCP) writes `draft_doc` only;
  Publish copies it into `published_doc`, which is all learners ever read. The MCP door
  has no publish tool, and must not get one. Publishing needs `users.username`, because
  that is the author name learners see (never the email).
- **Grading runs in the browser** and the answers ship inside the lesson. Self-study, not
  an exam; do not build anything on the assumption that a score is trustworthy. Only the
  first check of a lesson load is saved; a retry is practice.
- **The MCP endpoint speaks two protocol generations**: the `initialize` handshake
  (2025-03-26 to 2025-11-25) and 2026-07-28 (no handshake, `server/discover`, version per
  request). Stateless, no sessions, so GET answers 405. Check the current spec before
  touching the wire format.
- **Flags are SVG files in [flags/](flags/), never emoji**: Windows draws a flag emoji as
  two letters. They are flag-icons 7.8.0 (MIT, [flags/LICENSE](flags/LICENSE)), 4x3. `es`
  and `rs` are hand-simplified to their civil flags and `hr` to its shield, because the
  originals are 30-180 KB of coat of arms drawn at 24px. A new language gets its `flag`
  in `LANGUAGES` in [logic.js](logic.js) plus the file; `tests/language-logic.test.mjs`
  fails on a named flag with no file, an unused file, or anything scriptable inside one.
- **Fonts:** IBM Plex Sans for everything, IBM Plex Mono only in the JSON editor and code.
  Both are self-hosted already; the design hook's warning on Plex Mono is suppressed for
  this view's `style.css` in `.impeccable/config.json` on purpose.

## Tests

`tests/language-logic.test.mjs`, `tests/language-components.test.mjs`,
`tests/language-validator.test.php` (pure), `tests/language-controller.test.php` (local
scratch DB, both doors). Details in [tests/CLAUDE.md](../../tests/CLAUDE.md).

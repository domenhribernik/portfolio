# views/projects (the projects wall)

One public page carrying **every** `components/project-data.js` entry as a screenshot
tile. The homepage prints only six (see `homepageEntries()` in
`components/projects-index/logic.js`). New registry entries appear here automatically.

## Layout

Title and one sentence, then three groups in this order: **Personal projects**,
**Client work**, **Academic**. Personal leads with the `FEATURED` ranking (the same list
the homepage uses), then the rest newest first; the first two print at double size with
their full description, every other tile prints the description's first sentence.
Academic hoists `thesis` to the front. A group of exactly four runs four across so it
leaves no orphan. All of that is [logic.js](logic.js) (`buildWall()`), tested by
[tests/projects-wall-logic.test.mjs](../../tests/projects-wall-logic.test.mjs).

The tile itself is shared with the homepage: [components/project-tile/](../../components/project-tile/).

**No newspaper furniture.** This page used to be a broadsheet (section letters, folios,
Fig. captions, a dateline, a colophon). The owner asked for it to stop being a newspaper
and just show the work. Don't add labels, kickers or counts beyond the one count beside
each group heading.

## Screenshots

Each tile shows `image` from the registry, captured by
`node tools/project-shots/capture.mjs [keys...] [--base URL]`. Pages that need PHP or the
database render error states under a static server, so capture those against XAMPP and
look at the result before adding the `image` field. A project with no `image` prints a
plate with the address it opens; that is the intended fallback, not a bug.

## Generated fallback

The crawlable fallback between the `<!-- seo:archive:start -->` / `<!-- seo:archive:end -->`
markers in `index.html` is **generated, do not hand-edit**. Run
`node tools/seo/generate.js` after touching the registry. It lists the same groups in the
same order, because the generator imports `buildWall()`. See
[tools/seo/CLAUDE.md](../../tools/seo/CLAUDE.md).

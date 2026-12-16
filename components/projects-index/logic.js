/* DOM-free decision logic for <projects-index>, the homepage projects
   block. Tested by tests/projects-index-logic.test.mjs.

   The homepage shows six projects as screenshot tiles and hands
   everything else to views/projects. */

/* Hand-ranked selection, best first. Registry keys from
   components/project-data.js; the test suite runs this list against the
   live registry so a renamed or deleted entry fails the build. Also the
   lead order of the personal group on views/projects. */
export const FEATURED = [
  'battleship',
  'seam',
  'nebo',
  'tarok',
  'workout',
  'recipes',
  'maze',
  'botaniq',
  'guitarBackingTracks',
];

export const HOMEPAGE_COUNT = 6;

/* The featured registry entries in FEATURED order, each carrying its
   registry key. Unknown keys are skipped (the tests catch the drift). */
export function featuredEntries(registry) {
  return FEATURED
    .filter(key => registry[key])
    .map(key => ({ key, ...registry[key] }));
}

/* What the homepage prints: the best-ranked featured entries that have a
   screenshot, topped up in rank order by ones that don't. A project whose
   screenshot lands later takes its rank back on its own. */
export function homepageEntries(registry, count = HOMEPAGE_COUNT) {
  const ranked = featuredEntries(registry);
  const withShot = ranked.filter(e => e.image);
  const without = ranked.filter(e => !e.image);
  const picked = new Set([...withShot, ...without].slice(0, count));
  return ranked.filter(e => picked.has(e));
}

/* Every registry entry counts toward the "all N projects" link. */
export function archiveCount(registry) {
  return Object.keys(registry).length;
}

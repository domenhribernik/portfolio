/* DOM-free builder for the views/projects wall, the page that carries
   every project in components/project-data.js. Tested by
   tests/projects-wall-logic.test.mjs. The SEO generator imports
   buildWall too, so the crawlable fallback lists the same groups in the
   same order. */

/* Group order is the page order. Personal projects lead because they are
   most of the work and the ones a visitor can open and use; `ranked`
   means the group starts with FEATURED (the homepage ranking) and runs
   the rest newest first. `leadKey` hoists one entry to the front. */
export const GROUPS = [
  { id: 'personal', category: 'passion', label: 'Personal projects', ranked: true },
  { id: 'client', category: 'professional', label: 'Client work' },
  { id: 'academic', category: 'academic', label: 'Academic', leadKey: 'thesis' },
];

/* How many tiles at the top of the first group print at double size. */
export const LARGE_COUNT = 2;

export function buildWall(registry, featured = []) {
  const groups = GROUPS
    .map(({ id, category, label, ranked, leadKey }) => {
      //? Registry insertion order is oldest first.
      let entries = Object.keys(registry)
        .filter(key => registry[key].category === category)
        .map(key => ({ key, ...registry[key] }))
        .reverse();
      if (ranked) {
        const rank = key => {
          const i = featured.indexOf(key);
          return i < 0 ? Infinity : i;
        };
        //? Array.prototype.sort is stable, so unranked keep newest-first.
        entries = entries.sort((a, b) => rank(a.key) - rank(b.key));
      }
      if (leadKey) {
        const at = entries.findIndex(e => e.key === leadKey);
        if (at > 0) entries.unshift(...entries.splice(at, 1));
      }
      return { id, label, entries };
    })
    .filter(group => group.entries.length > 0);

  groups.forEach((group, g) => {
    group.entries = group.entries.map((entry, i) => ({
      ...entry,
      large: g === 0 && i < LARGE_COUNT,
    }));
  });

  return groups;
}

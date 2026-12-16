import { projects } from '../../components/project-data.js';
import { FEATURED } from '../../components/projects-index/logic.js';
import { tileModel, unifyPlates } from '../../components/project-tile/logic.js';
import { tileHtml } from '../../components/project-tile/tile.js';
import { buildWall } from './logic.js';

/* The projects wall: every registry entry as a screenshot tile, in the
   groups and order logic.js decides. Tiles are the shared
   components/project-tile; this file only prints the groups. */

const SITE = '../../';

function groupHtml({ id, label, entries }) {
    //? The bigger the tile, the more it says: a large tile prints the
    //  whole description, a standard one its opening sentence.
    const models = unifyPlates(entries.map(entry =>
        tileModel(entry, { site: SITE, blurb: entry.large ? 'full' : 'first' })));
    const tiles = models
        .map((model, i) => tileHtml(model, { size: entries[i].large ? 'lg' : '' }))
        .join('');
    return `
        <section class="wall__group" id="${id}" aria-labelledby="${id}-title">
            <h2 class="wall__group-title" id="${id}-title">${label} <span class="wall__count">${entries.length}</span></h2>
            <div class="wall__grid${entries.length === 4 ? ' wall__grid--four' : ''}">${tiles}</div>
        </section>`;
}

document.getElementById('wall').innerHTML = buildWall(projects, FEATURED).map(groupHtml).join('');

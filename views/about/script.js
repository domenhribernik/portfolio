import { projects } from '../../components/project-data.js';
import { FEATURED } from '../../components/projects-index/logic.js';
import { tileModel, unifyPlates } from '../../components/project-tile/logic.js';
import { tileHtml } from '../../components/project-tile/tile.js';
import { buildWall } from '../projects/logic.js';

/* The about page tells the career story, so it prints the work that
   belongs to it: client sites and academic research, as the same
   screenshot tiles the projects wall uses, in the wall's order.
   Personal projects live on views/projects; this page points there. */

const SITE = '../../';
const ON_THIS_PAGE = ['client', 'academic'];

function groupHtml({ id, label, entries }) {
    const models = unifyPlates(entries.map(entry => tileModel(entry, { site: SITE, blurb: 'first' })));
    //? Four across for four, three for anything else, so no row leaves an orphan.
    const cols = entries.length === 4 ? 4 : 3;
    return `
        <div class="about-group reveal" id="${id}">
            <h2 class="about-head">${label} <span class="about-head__count">${entries.length}</span></h2>
            <div class="about-tiles" style="--cols:${cols}">${models.map(m => tileHtml(m)).join('')}</div>
        </div>`;
}

const groups = buildWall(projects, FEATURED);
const personal = groups.find(g => g.id === 'personal');
const more = personal
    ? `<p class="about-more">Plus ${personal.entries.length} personal projects, games and tools I built for myself.
            <a href="../projects/">See every project<i class="fas fa-arrow-right" aria-hidden="true"></i></a></p>`
    : '';

document.getElementById('work-groups').innerHTML =
    groups.filter(g => ON_THIS_PAGE.includes(g.id)).map(groupHtml).join('') + more;

//? Scroll reveal. The hidden state is gated on this class, so content
//  stays visible if this script never runs. Runs after the tiles are in,
//  so the rendered groups are observed too.
document.body.classList.add('reveals-on');

const revealObserver = new IntersectionObserver((entries, obs) => {
    entries.forEach(entry => {
        if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            obs.unobserve(entry.target);
        }
    });
}, { threshold: 0.12, rootMargin: '0px 0px -40px 0px' });

document.querySelectorAll('.reveal').forEach(el => revealObserver.observe(el));

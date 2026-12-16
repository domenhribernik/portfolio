import { projects } from '../project-data.js';
import { tileModel, unifyPlates } from '../project-tile/logic.js';
import { tileHtml } from '../project-tile/tile.js';
import { homepageEntries, archiveCount } from './logic.js';

/* <projects-index>
   The homepage projects block: six screenshot tiles of the best-ranked
   projects (see homepageEntries in logic.js), then one link to
   views/projects, where every project is. Tile markup and styles are
   shared with that page (components/project-tile/); the grid is
   .pindex in views/homepage/kinetic.css. */

class ProjectsIndex extends HTMLElement {
  connectedCallback() {
    this.classList.add('pindex');
    const tiles = unifyPlates(homepageEntries(projects)
      .map(entry => tileModel(entry, { blurb: 'first' })))
      .map(model => tileHtml(model))
      .join('');

    this.innerHTML = `
      <div class="pindex__grid">${tiles}</div>
      <p class="pindex__all">
        <a href="views/projects/">See all ${archiveCount(projects)} projects<i class="fas fa-arrow-right" aria-hidden="true"></i></a>
      </p>`;
  }
}

customElements.define('projects-index', ProjectsIndex);

---
version: 1
slug: "views-projects"
primary_target: "views/projects"
related_targets: ["views/projects/index.html","views/projects/script.js","views/projects/style.css","views/projects/logic.js"]
---

# views/projects: the projects wall

Scope: the full list of every registry project. Mode: Experience (the visitor came to see the work; the interface recedes).

Audience and job: recruiters, collaborators and curious visitors scanning what Domen has built, then clicking into the running thing. Proof is the projects themselves: real screenshots of the live views, captured by tools/project-shots. Constraints: registry-driven (components/project-data.js), no build step, crawlable fallback stays generated.

## Direction contract

THESIS: Show, don't describe. Every project is its own screenshot, so the wall reads as two dozen different worlds side by side. Refuses the broadsheet costume (section letters, folios, Fig. captions, colophon) and the gradient-plus-icon placeholder plate.

OWN-WORLD: House paper/ink/clay. Screenshots in a 3px-radius frame with a hairline edge on Gallery Paper; titles in Bricolage 800 sentence case; body in Plex stone; no mono labels except the group count. A project without a screenshot gets a Shadowed Paper plate carrying its name (or domain) in large Bricolage, never an icon tile.

STORY: Land, see "Projects" and immediately a grid of real screens; recognise a game, a sky map, a bouquet; click one and play it.

FIRST VIEWPORT: Short "Projects" title plus one plain sentence, then the first row: the top two ranked personal projects at half width each, large screenshots, titles under them. The rest runs three to a row.

FORM: Screenshot wall, user-locked in the question round (option 1 of 3 offered); no concept-seed roll. Signature interaction: hovering or focusing a tile slowly pans its screenshot down the captured page, like scrolling the project.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance

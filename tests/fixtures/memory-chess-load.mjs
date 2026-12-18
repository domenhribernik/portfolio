/* Loads one of views/memory-chess/js/ the way the page does: as a classic
   script. They export through `module` when there is one, but under this
   repo's "type": "module" a plain require() would parse them as ES modules,
   so the source is run with a stand-in. */
import { readFileSync } from 'node:fs';

export function load(name) {
    const src = readFileSync(new URL(`../../views/memory-chess/js/${name}.js`, import.meta.url), 'utf8');
    const module = { exports: {} };
    new Function('module', src)(module);
    return module.exports;
}

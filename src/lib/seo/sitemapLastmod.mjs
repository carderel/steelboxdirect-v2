/**
 * SITEMAP lastmod, THE DISK HALF
 * ==============================
 *
 * Reads the committed content table, src/data/routeContent.json, once per process, and serves the
 * route -> lastmod index to both callers: the sitemap serialize hook here in Node, and the page
 * bundle through the virtual module virtual:route-lastmod-index (routeLastmodIndexPlugin below,
 * registered in astro.config.mjs and vitest.config.ts). Resolution is src/lib/seo/lastmodResolve.mjs.
 *
 * WHAT A DATE MEANS (owner rule 2026-12-06). The moment the route's rendered CONTENT last changed:
 * title, description, body text, links, images and JSON-LD, with site chrome and volatile fields left
 * out. scripts/generate-route-lastmod.mjs fingerprints the built HTML and stamps a route only when its
 * fingerprint moves. History of the field: 2026-08-28 a git table of page module commits (the build
 * once shelled out to git and Cloudflare's shallow clone dated 8 of 54 URLs, which is why the dates
 * have been committed data ever since); 2026-12-06 content fingerprints, because module commits
 * understated pages fed by data modules and, widened to imports, overstated pages sharing them.
 *
 * NO GIT, NO CHILD PROCESS, NO CLOCK IN THIS FILE. It reads one committed JSON file. A route absent
 * from the table ships without a lastmod; omission is honest, invention is not.
 *
 * No em dash and no en dash in this file: the build time dash guard scans it.
 */

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lastmodIn } from './lastmodResolve.mjs';

const REPO_ROOT = fileURLToPath(new URL('../../../', import.meta.url));

/** The committed table, repo relative. Written only by scripts/generate-route-lastmod.mjs. */
export const ROUTE_CONTENT_PATH = 'src/data/routeContent.json';

let index = null;

/** { routes: { path: lastmod } }, built once from the committed table. Hashes stay out of the bundle. */
export function buildLastmodIndex() {
  if (index) return index;
  const abs = join(REPO_ROOT, ROUTE_CONTENT_PATH);
  const routes = {};
  if (existsSync(abs)) {
    const table = JSON.parse(readFileSync(abs, 'utf8'))?.routes ?? {};
    for (const key of Object.keys(table).sort()) {
      if (typeof table[key]?.lastmod === 'string') routes[key] = table[key].lastmod;
    }
  }
  if (Object.keys(routes).length === 0) {
    console.warn(
      `[sitemap] ${ROUTE_CONTENT_PATH} is missing or empty, so URLs will ship without <lastmod> ` +
        'rather than with a fabricated one. Run: npm run generate:route-lastmod',
    );
  }
  index = { routes };
  return index;
}

/** Test seam: forget the cached index so a guard can rebuild it. */
export function resetLastmodCache() {
  index = null;
}

/** The lastmod for one URL, or undefined when the table does not know it. */
export function lastmodFor(url) {
  return lastmodIn(buildLastmodIndex(), url);
}

/** The @astrojs/sitemap serialize hook. Always returns the item; never drops an entry. */
export function serializeWithLastmod(item) {
  const lastmod = lastmodFor(item.url);
  return lastmod ? { ...item, lastmod } : item;
}

/** The specifier page code imports. Declared for TypeScript in src/env.d.ts. */
export const LASTMOD_INDEX_ID = 'virtual:route-lastmod-index';
const RESOLVED_LASTMOD_INDEX_ID = `\0${LASTMOD_INDEX_ID}`;

/** Vite plugin serving buildLastmodIndex() into the bundle as a default export. */
export function routeLastmodIndexPlugin() {
  return {
    name: 'sbd-route-lastmod-index',
    resolveId(id) {
      return id === LASTMOD_INDEX_ID ? RESOLVED_LASTMOD_INDEX_ID : null;
    },
    load(id) {
      if (id !== RESOLVED_LASTMOD_INDEX_ID) return null;
      return `export default ${JSON.stringify(buildLastmodIndex())};\n`;
    },
  };
}

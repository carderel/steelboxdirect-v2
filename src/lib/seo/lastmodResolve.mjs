/**
 * lastmod RESOLUTION, THE PURE HALF
 * =================================
 *
 * The one function that turns a URL into a lastmod, with every fact it needs handed to it as data.
 * It reads no file, spawns no process and consults no clock. Two callers need it and only one may
 * touch the disk:
 *
 *   1. The sitemap serialize hook in astro.config.mjs (plain Node, build time), through lastmodFor()
 *      in src/lib/seo/sitemapLastmod.mjs, which reads the committed table from disk.
 *   2. Every dateModified in the JSON-LD, through src/lib/schema/buildPageSchema.ts inside the page
 *      bundle, which the Cloudflare adapter will not let import node:fs. It receives the SAME index
 *      as the virtual module virtual:route-lastmod-index (routeLastmodIndexPlugin()).
 *
 * One resolver, one index, two callers, so the sitemap <lastmod> and the page's dateModified are one
 * fact rendered twice.
 *
 * THE INDEX (since 2026-12-06, content dating). { routes: { "/path/": "<ISO instant>" } }, read from
 * src/data/routeContent.json, which scripts/generate-route-lastmod.mjs writes from fingerprints of
 * the built HTML: a route's date is the moment its rendered content last changed. Keyed by URL path,
 * because content is a property of the URL (fourteen city URLs from one template change separately).
 *
 * OMISSION IS THE SUPPORTED ANSWER. A URL the table does not know returns undefined and both callers
 * ship nothing. Server rendered routes (no built HTML, nothing to fingerprint) are never in the table.
 * Nothing here falls back to build time or to today; the compliance guards scan for that.
 *
 * No em dash and no en dash in this file: the build time dash guard scans it.
 */

/** "/delivery" and "/delivery/" are one route; a path with a file extension is left alone. */
export function routeKey(pathname) {
  if (pathname === '' || pathname === '/') return '/';
  const last = pathname.split('/').filter(Boolean).pop() ?? '';
  if (pathname.endsWith('/') || last.includes('.')) return pathname;
  return `${pathname}/`;
}

export function lastmodIn(index, url) {
  let pathname;
  try {
    pathname = new URL(url).pathname;
  } catch {
    return undefined;
  }
  const routes = index?.routes ?? {};
  const key = routeKey(pathname);
  return Object.hasOwn(routes, key) ? routes[key] : undefined;
}

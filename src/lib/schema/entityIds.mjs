/**
 * src/lib/schema/entityIds.mjs
 *
 * The @id values of the sitewide entity nodes (Organization, LocalBusiness, WebSite) that
 * src/lib/schema/entities.ts emits on every page. Plain JavaScript so the same constants are
 * re-exported by entities.ts (the graph) and imported by scripts/route-content.mjs (the lastmod
 * fingerprint, pure Node). One copy, so the fingerprint exclusion cannot drift from the graph.
 */

export const SITE_URL = 'https://steelboxdirect.com';
export const ORG_ID = `${SITE_URL}/#organization`;
export const LOCALBUSINESS_ID = `${SITE_URL}/#localbusiness`;
export const WEBSITE_ID = `${SITE_URL}/#website`;

/** Sitewide entity node ids. Their content is site identity, not page content. */
export const SITEWIDE_ENTITY_IDS = Object.freeze([ORG_ID, LOCALBUSINESS_ID, WEBSITE_ID]);

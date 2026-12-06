/**
 * scripts/route-content.mjs
 *
 * CONTENT FINGERPRINTS FOR ROUTE lastmod (owner rule 2026-12-06: date by CONTENT).
 *
 * A route's lastmod is the moment its rendered content last changed, not the moment some file
 * behind it was committed. Dating by file over and understated at once: a page whose FAQ lives in a
 * data module never moved, and a data module shared by thirty pages moved all thirty when one
 * sentence changed for one of them. Google ignores a lastmod that is not consistently accurate, so
 * both directions are defects. This module reads the BUILT HTML and reduces each prerendered route to
 * a fingerprint of what a visitor or a crawler actually gets; scripts/generate-route-lastmod.mjs
 * compares it with the committed table src/data/routeContent.json and stamps a new lastmod only on
 * the routes whose fingerprint moved.
 *
 * WHAT IS IN A FINGERPRINT
 *   - <title> and the meta description: what the result shows in search.
 *   - The page body: everything inside <main>, plus the Quick Facts card that BaseLayout renders
 *     between </main> and the footer (page specific facts, not chrome).
 *     From that region: visible text, link targets (href), image and iframe sources (src) and alt
 *     text. Image sources keep their name and lose Astro's content hash, so an image swap to a new
 *     file counts and a rebuild does not.
 *   - Every JSON-LD block, parsed and re-serialised with sorted keys, minus VOLATILE_LD_KEYS and
 *     minus the content of the sitewide entity nodes (see isSitewideEntityNode).
 *
 * WHAT IS LEFT OUT, AND WHY
 *   - Site chrome: the nav (before <main>), the footer and the floating sidebar (after the Quick
 *     Facts card). A footer tweak is not a change to every page.
 *   - The sitewide Organization, LocalBusiness and WebSite JSON-LD nodes (ids from
 *     src/lib/schema/entityIds.mjs). JSON-LD chrome: a sameAs addition is not a change to every page.
 *   - <script>, <style>, <template>, <noscript> and comments: code and styling, not content.
 *   - All other attributes (classes, data-astro-cid-*, ids): styling and build noise.
 *   - VOLATILE_LD_KEYS below. dateModified is derived FROM the table, so including it would make
 *     every stamp change the fingerprint and the next run stamp again, forever. priceValidUntil is
 *     build date plus one year (src/data/pricing.ts) and would change daily with no content change.
 *   - Whitespace differences, and the content hash in /_astro/ asset names.
 *   - The "checked <date>" tail of the Google reviews sentence (rating and count still count).
 *
 * Pure Node, no dependencies beyond node:crypto, so the guard, the generator and the CI workflow all
 * run the same code. Astro's output is machine written and regular, which is what makes a small
 * tokenizer adequate here; the guard tests exercise it on real built pages.
 */

import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { SITEWIDE_ENTITY_IDS } from '../src/lib/schema/entityIds.mjs';

/** JSON-LD keys whose values are not content. See the header. */
export const VOLATILE_LD_KEYS = new Set(['dateModified', 'priceValidUntil']);

/** Elements whose contents are never content. */
const SKIP_ELEMENTS = ['script', 'style', 'template', 'noscript'];

/** Attributes kept, by element. Everything else is styling or build noise. */
const KEPT_ATTRS = { a: ['href'], img: ['src', 'alt'], iframe: ['src', 'title'], area: ['href', 'alt'] };

/**
 * /_astro/name.HASH.ext and /_astro/name.HASH_HASH.ext -> /_astro/name.ext
 * Vite hashes are base64url, so "_" and "-" are legal INSIDE the 8 character hash as well as between
 * the hash and the image-service suffix: name.Bk5mQL_A.jpg, name.D2YR0oq__2cU06M.webp.
 */
export function stripAssetHashes(text) {
  return text.replace(/(\/_astro\/[^"'\s?)]+?)\.[A-Za-z0-9_-]{8}(?:_[A-Za-z0-9_-]+)?(\.[a-z0-9]+)/g, '$1$2');
}

/**
 * The Google reviews sentence (src/data/googleReviews.ts) ends ", checked <Month D, YYYY>". The date
 * moves on every weekly re-check even when nothing a visitor cares about changed, so it is dropped
 * from the fingerprint. The rating and the count stay in, so a new review or a rating change still
 * re-dates the page.
 */
const REVIEWS_CHECKED_DATE = /(stars from \d+ Google reviews?), checked [A-Z][a-z]+ \d{1,2}, \d{4}/g;
export function stripReviewCheckedDate(text) {
  return text.replace(REVIEWS_CHECKED_DATE, '$1');
}

const SITEWIDE_IDS = new Set(SITEWIDE_ENTITY_IDS);

/**
 * Sitewide entity nodes (Organization, LocalBusiness, WebSite from src/lib/schema/entities.ts) are
 * site identity, emitted identically on every page; like the footer, an edit to them (a new sameAs
 * profile, a phone number) is not a change to any page. A full node with one of those ids collapses
 * to a bare reference, so the page still counts THAT it points at the entity, but not what the
 * entity says. Page specific nodes (WebPage, Article, FAQPage, Product, BreadcrumbList) still count.
 */
function isSitewideEntityNode(value) {
  return typeof value['@id'] === 'string' && SITEWIDE_IDS.has(value['@id']) && '@type' in value;
}

function stripVolatile(value) {
  if (Array.isArray(value)) return value.map(stripVolatile);
  if (value && typeof value === 'object') {
    if (isSitewideEntityNode(value)) return { '@id': value['@id'] };
    const out = {};
    for (const key of Object.keys(value).sort()) {
      if (VOLATILE_LD_KEYS.has(key)) continue;
      out[key] = stripVolatile(value[key]);
    }
    return out;
  }
  return value;
}

function jsonLdBlocks(html) {
  const out = [];
  for (const m of html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    let parsed;
    try {
      parsed = JSON.parse(m[1]);
    } catch {
      // Unparseable JSON-LD is still content; keep its text so a change to it is never invisible.
      out.push(`unparsed:${m[1].replace(/\s+/g, ' ').trim()}`);
      continue;
    }
    out.push(JSON.stringify(stripVolatile(parsed)));
  }
  return out;
}

function attr(tag, name) {
  const m = new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag);
  return m ? (m[2] ?? m[3] ?? m[4] ?? '') : null;
}

/** Visible text, kept attributes, in document order, from an HTML fragment. */
function bodyTokens(fragment) {
  let s = fragment.replace(/<!--[\s\S]*?-->/g, ' ');
  for (const el of SKIP_ELEMENTS) {
    s = s.replace(new RegExp(`<${el}\\b[\\s\\S]*?<\\/${el}>`, 'gi'), ' ');
  }
  const tokens = [];
  for (const m of s.matchAll(/<([a-zA-Z][\w-]*)\b[^>]*>|<\/[^>]+>|([^<]+)/g)) {
    if (m[2] !== undefined) {
      const text = stripReviewCheckedDate(m[2].replace(/\s+/g, ' ').trim());
      if (text) tokens.push(text);
      continue;
    }
    const name = (m[1] ?? '').toLowerCase();
    const kept = KEPT_ATTRS[name];
    if (!kept) continue;
    for (const a of kept) {
      const v = attr(m[0], a);
      if (v !== null && v !== '') tokens.push(`@${name}.${a}=${stripAssetHashes(v)}`);
    }
  }
  return tokens;
}

function between(html, startRe, endRe) {
  const start = startRe.exec(html);
  if (!start) return '';
  const rest = html.slice(start.index);
  const end = endRe.exec(rest);
  return end ? rest.slice(0, end.index) : rest;
}

/** The normalised content of one built page, as a string. Exported for debugging and tests. */
export function routeContent(html) {
  const title = (/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? '').replace(/\s+/g, ' ').trim();
  const descTag = /<meta\b[^>]*name=["']description["'][^>]*>/i.exec(html)?.[0] ?? '';
  const description = (attr(descTag, 'content') ?? '').replace(/\s+/g, ' ').trim();
  const main = between(html, /<main\b/i, /<\/main>/i);
  // The Quick Facts card sits between </main> and the site footer. Chrome after it (footer,
  // floating sidebar) is cut off at <footer.
  const afterMain = between(html, /<\/main>/i, /<footer\b/i);
  return [
    `title:${title}`,
    `description:${description}`,
    'body:',
    ...bodyTokens(main),
    ...bodyTokens(afterMain),
    'jsonld:',
    ...jsonLdBlocks(html).map((b) => stripAssetHashes(b)),
  ].join('\n');
}

export function fingerprint(html) {
  return createHash('sha256').update(routeContent(html)).digest('hex');
}

/**
 * Every prerendered route in a build as URL path -> absolute file. Only directory index pages are
 * routes ("/delivery/" is dist/delivery/index.html). Server rendered routes (prerender = false)
 * write no HTML and so never appear here; they carry no content fingerprint and no lastmod. Loose
 * .html files (404.html, the 3d embeds) are not routes in the sitemap and are skipped.
 */
export function builtRoutes(distDir) {
  const out = new Map();
  if (!existsSync(distDir)) return out;
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const abs = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === '_astro' || entry.name === '_worker.js') continue;
        walk(abs);
      } else if (entry.name === 'index.html') {
        const rel = relative(distDir, dir).split(sep).join('/');
        out.set(rel === '' ? '/' : `/${rel}/`, abs);
      }
    }
  };
  walk(distDir);
  return new Map([...out].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}

/** Route path -> fingerprint for every prerendered route in a build. */
export function fingerprintBuild(distDir) {
  const out = new Map();
  for (const [route, file] of builtRoutes(distDir)) out.set(route, fingerprint(readFileSync(file, 'utf8')));
  return out;
}

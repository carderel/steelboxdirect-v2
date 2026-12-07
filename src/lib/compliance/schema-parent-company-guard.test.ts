/**
 * SCHEMA PARENT COMPANY GUARD
 * ===========================
 *
 * Owner ruling 2026-12-06: the parent company name "Freedom Conex" appears in exactly the places a
 * visitor sees it, which are the agent strip in the nav, the footer, and the legal pages (terms,
 * privacy). It must have ZERO presence in structured data (JSON-LD) anywhere on the site. Before the
 * ruling it leaked into FAQPage schema through the homepage rent-to-own answer, the product hub
 * rental answer and the buying guide "broker or real dealer" answer, because those answers feed both
 * the visible FAQ and the schema.
 *
 * Where visible copy is allowed to name the parent company but the same text feeds schema, the fix is
 * to SPLIT the text (separate visible and schema strings), never to weaken this guard.
 *
 * Owner ruling 2026-12-07: the name is also removed from the VISIBLE <main> body of /contact/,
 * /container-buying-guide/, every /shipping-containers-for-sale/<slug>/ product page and the blog
 * post /blog/buying-shipping-container-facebook-marketplace/. The nav agent strip and footer stay
 * (they sit outside <main>), as do /about/, /ai-info/, /rent-to-own/, /terms/ and /privacy/. Tier 3
 * below scopes the check to <main> so the sitewide strip and footer remain allowed.
 *
 * TIER 1 (source, always runs): the homepage FAQ data module, which feeds FAQPage JSON-LD directly.
 *
 * TIER 2 (dist/, FAILS without it, same ruling as review-count-guard.test.ts: a skipped check reads as
 * a green run): every <script type="application/ld+json"> block in every built HTML page is free of
 * the name. A positive control confirms the visible nav strip and footer still carry it, so the scan
 * is proven to be reading real pages and the ruling's visible half has not been over-applied.
 */

import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { homeFaqs } from '../../data/homeFaq';

const REPO_ROOT = join(import.meta.dirname, '..', '..', '..');
const DIST = join(REPO_ROOT, 'dist');
const rel = (p: string) => relative(REPO_ROOT, p).split(sep).join('/');

/** "Freedom Conex", "FreedomConex", "freedom-conex" (URLs), any case. */
const PARENT = /freedom[\s\-_]*conex/i;

/* ------------------------------------------------------------------ tier 1: source */

describe('schema parent company guard: source data that feeds FAQPage JSON-LD', () => {
  it('the pattern catches every spelling it exists for', () => {
    for (const s of ['Freedom Conex', 'FREEDOM CONEX LLC', 'freedomconex.com', 'freedom-conex']) {
      expect(PARENT.test(s), s).toBe(true);
    }
  });

  it('homeFaq answers (text and html) never name the parent company', () => {
    expect(homeFaqs.length).toBeGreaterThan(0);
    for (const f of homeFaqs) {
      for (const field of [f.q, f.a, (f as { html?: string }).html ?? '']) {
        expect(PARENT.test(field), `homeFaq "${f.q}" names the parent company`).toBe(false);
      }
    }
  });
});

/* ------------------------------------------------------------------ tier 2: dist */

const BUILT = existsSync(join(DIST, 'index.html'));
const NOT_BUILT =
  'dist/ is not built, so this assertion could not read the output it exists to police. Run ' +
  '`npm run build` first. A skip here would read as a pass while checking nothing.';

function htmlFiles(dir: string): string[] {
  const out: string[] = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...htmlFiles(p));
    else if (e.name.endsWith('.html')) out.push(p);
  }
  return out;
}

const LD_JSON = /<script[^>]*type=["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi;

describe('schema parent company guard: built JSON-LD', () => {
  it('dist/ is built', () => {
    expect(BUILT, NOT_BUILT).toBe(true);
  });

  it('no JSON-LD block on any built page names the parent company', () => {
    expect(BUILT, NOT_BUILT).toBe(true);
    const files = htmlFiles(DIST);
    let blocks = 0;
    const hits: string[] = [];
    for (const f of files) {
      const html = readFileSync(f, 'utf8');
      for (const m of html.matchAll(LD_JSON)) {
        blocks++;
        const k = m[1].search(PARENT);
        if (k >= 0) hits.push(`${rel(f)}: ...${m[1].slice(Math.max(0, k - 80), k + 40).replace(/\s+/g, ' ')}...`);
      }
    }
    // Floor so a broken regex or an empty dist cannot pass by scanning nothing.
    expect(blocks, 'found almost no JSON-LD blocks: the scan is not reading real pages').toBeGreaterThan(20);
    expect(hits, `Freedom Conex in structured data (owner ruling 2026-12-06):\n${hits.join('\n')}`).toEqual([]);
  });

  it('positive control: visible nav strip and footer still name the parent company', () => {
    expect(BUILT, NOT_BUILT).toBe(true);
    for (const route of ['', 'about', 'shipping-containers-for-sale']) {
      const p = join(DIST, route, 'index.html');
      expect(existsSync(p), `missing built page /${route}`).toBe(true);
      const visible = readFileSync(p, 'utf8').replace(LD_JSON, '');
      const strip = visible.match(/<div class="agent-strip"[\s\S]*?<\/div>\s*<\/div>/)?.[0] ?? '';
      const footer = visible.match(/<footer[\s\S]*?<\/footer>/i)?.[0] ?? '';
      expect(PARENT.test(strip), `/${route} nav agent strip no longer names the parent company`).toBe(true);
      expect(PARENT.test(footer), `/${route} footer no longer names the parent company`).toBe(true);
    }
  });
});

/* ------------------------------------------------------------------ tier 3: visible <main> body */

/** Product slug pages: every built child directory of /shipping-containers-for-sale/ with an index. */
function productSlugRoutes(): string[] {
  const hub = join(DIST, 'shipping-containers-for-sale');
  if (!existsSync(hub)) return [];
  return readdirSync(hub, { withFileTypes: true })
    .filter((e) => e.isDirectory() && existsSync(join(hub, e.name, 'index.html')))
    .map((e) => `shipping-containers-for-sale/${e.name}`);
}

const MAIN = /<main[\s>][\s\S]*?<\/main>/i;

describe('parent company guard: visible <main> body (owner ruling 2026-12-07)', () => {
  it('contact, buying guide, every product slug page and the Facebook Marketplace post never name it in <main>', () => {
    expect(BUILT, NOT_BUILT).toBe(true);
    const products = productSlugRoutes();
    // Floor so an empty or renamed product directory cannot pass by scanning nothing.
    expect(products.length, "found fewer built product slug pages than the 3 that exist (20ft, 40ft, 40ft HC)").toBeGreaterThanOrEqual(3);
    const routes = [
      'contact',
      'container-buying-guide',
      'blog/buying-shipping-container-facebook-marketplace',
      ...products,
    ];
    const hits: string[] = [];
    for (const route of routes) {
      const p = join(DIST, route, 'index.html');
      expect(existsSync(p), `missing built page /${route}/`).toBe(true);
      const html = readFileSync(p, 'utf8').replace(LD_JSON, '');
      const main = html.match(MAIN)?.[0];
      expect(main, `/${route}/ has no <main> element to scan`).toBeTruthy();
      const k = main!.search(PARENT);
      if (k >= 0) hits.push(`/${route}/: ...${main!.slice(Math.max(0, k - 80), k + 40).replace(/\s+/g, ' ')}...`);
    }
    expect(hits, `Freedom Conex in visible body copy (owner ruling 2026-12-07):\n${hits.join('\n')}`).toEqual([]);
  });

  it('positive control: those same pages still name it in the nav strip and footer', () => {
    expect(BUILT, NOT_BUILT).toBe(true);
    for (const route of ['contact', 'container-buying-guide', 'blog/buying-shipping-container-facebook-marketplace']) {
      const html = readFileSync(join(DIST, route, 'index.html'), 'utf8').replace(LD_JSON, '');
      const outsideMain = html.replace(MAIN, '');
      expect(PARENT.test(outsideMain), `/${route}/ strip/footer no longer names the parent company`).toBe(true);
    }
  });
});

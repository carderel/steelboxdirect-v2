/**
 * ROUTE lastmod FRESHNESS GUARD (content dating, rewritten 2026-12-06)
 * ====================================================================
 *
 * Owner rule (2026-12-06): a route's lastmod is the moment its rendered CONTENT last changed, and an
 * overstated date is as bad as an understated one, because Google ignores a lastmod that is not
 * consistently accurate. The dates live in the committed table src/data/routeContent.json
 * (route path -> { hash, lastmod }), written by scripts/generate-route-lastmod.mjs from fingerprints
 * of the built HTML (scripts/route-content.mjs). This guard is what makes that table trustworthy.
 *
 * WHY IT REPLACED THE OLD VERSION. Until 2026-12-06 this file compared a git file table with git log.
 * That table dated page MODULES, which understated every page fed by a data module (the home page
 * FAQ changed in homeFaq.ts and the home page kept an October date). The new staleness test is about
 * output, not history: if any built page's fingerprint differs from the table, the table is stale.
 *
 * WHAT IT ASSERTS
 *   1. The table is well formed: schema version, sorted URL path keys, a sha256 per route, and every
 *      lastmod a full instant with a numeric offset.
 *   2. STALENESS BLOCKS THE PUSH. Every prerendered route in dist/ has an entry and its fingerprint
 *      equals the table's hash; no entry exists for a route the build no longer produces. The
 *      pre-push gate runs this suite, so a changed page with no table update cannot ship. Without
 *      dist/ this FAILS rather than skips: a skip would read as a pass while checking nothing.
 *   3. The fingerprint counts what it should and nothing else: visible text, links, image names and
 *      JSON-LD count; site chrome, asset hashes, whitespace, dateModified and priceValidUntil do not.
 *   4. A second run is a no op: updateTable on unchanged fingerprints changes nothing, and stamping
 *      new dates into a page cannot move its fingerprint.
 *   5. lastmodFor() answers from the table with no git and no clock involved.
 *
 * WHEN THIS GUARD FAILS, THE FIX IS ONE COMMAND: npm run generate:route-lastmod, then commit
 * src/data/routeContent.json. Never hand edit the table.
 */

import { describe, it, expect } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { lastmodFor } from '../seo/sitemapLastmod.mjs';
import {
  ISO_WITH_OFFSET,
  SCHEMA_VERSION,
  TABLE_PATH,
  isoWithOffset,
  readTable,
  renderTable,
  resolveStamp,
  updateTable,
} from '../../../scripts/generate-route-lastmod.mjs';
import {
  builtRoutes,
  fingerprint,
  fingerprintBuild,
  routeContent,
  stripAssetHashes,
  stripReviewCheckedDate,
} from '../../../scripts/route-content.mjs';
import { SAME_AS } from '../schema/entities';

const REPO_ROOT = import.meta.dirname ? join(import.meta.dirname, '..', '..', '..') : process.cwd();
const DIST = join(REPO_ROOT, 'dist');
const FIX = 'npm run generate:route-lastmod, then commit src/data/routeContent.json';
const NOT_BUILT =
  'dist/ is not built, so the content table cannot be checked against the pages it dates. Run ' +
  '`npm run build` first. A skip here would read as a pass while checking nothing.';

const RAW = readFileSync(join(REPO_ROOT, TABLE_PATH), 'utf8');
const PARSED = JSON.parse(RAW);
const table: Record<string, { hash: string; lastmod: string }> = readTable();
const keys = Object.keys(table);

describe('route content table: well formed', () => {
  it('exists, carries the generator schema version, and is not thin', () => {
    expect(PARSED.schemaVersion).toBe(SCHEMA_VERSION);
    expect(keys.length, 'the table should cover the site').toBeGreaterThan(50);
  });

  it('keys are URL paths, sorted, and every entry has a sha256 and a full instant with offset', () => {
    expect(keys).toEqual([...keys].sort());
    const bad = keys.filter(
      (k) => !/^\/([^?#\s]*\/)?$/.test(k) || !/^[0-9a-f]{64}$/.test(table[k].hash) || !ISO_WITH_OFFSET.test(table[k].lastmod),
    );
    expect(bad, 'malformed table entries').toEqual([]);
  });

  it('is written exactly as the generator renders it, so diffs read one route per line', () => {
    expect(RAW).toBe(renderTable(table));
  });

  it('dates no route in the future', () => {
    const now = Date.now();
    expect(keys.filter((k) => Date.parse(table[k].lastmod) > now)).toEqual([]);
  });
});

describe('route content table: not stale (blocks the push)', () => {
  it('every built route has an entry whose hash matches its current content, and nothing extra', () => {
    if (!existsSync(DIST)) throw new Error(NOT_BUILT);
    const built = fingerprintBuild(DIST);
    expect(built.size, 'dist/ should hold a whole build').toBeGreaterThan(50);
    const stale = [...built].filter(([r, h]) => table[r] && table[r].hash !== h).map(([r]) => `  changed  ${r}`);
    const missing = [...built.keys()].filter((r) => !table[r]).map((r) => `  new      ${r}`);
    const removed = keys.filter((r) => !built.has(r)).map((r) => `  dropped  ${r}`);
    expect(
      [...stale, ...missing, ...removed],
      ['', 'ROUTE CONTENT TABLE IS STALE: built content differs from src/data/routeContent.json.', `Fix: ${FIX}.`, ''].join('\n'),
    ).toEqual([]);
  });

  it('server rendered routes are never in the table (no built HTML, nothing to date)', () => {
    if (!existsSync(DIST)) throw new Error(NOT_BUILT);
    expect(builtRoutes(DIST).has('/price/')).toBe(false);
    expect(table['/price/']).toBeUndefined();
  });
});

describe('route content fingerprint: counts content, ignores noise', () => {
  const page = (o: { title?: string; body?: string; ld?: object; footer?: string; nav?: string; img?: string } = {}) =>
    `<!DOCTYPE html><html><head><title>${o.title ?? 'Delivery'}</title>` +
    `<meta name="description" content="How delivery works">` +
    `<script type="application/ld+json">${JSON.stringify(o.ld ?? { '@type': 'WebPage', name: 'Delivery', dateModified: '2026-11-01T00:00:00.000Z' })}</script>` +
    `<script>window.x=${Math.random()}</script></head><body>` +
    `<nav>${o.nav ?? 'Home Sizes'}</nav><main class="a" data-astro-cid-x>` +
    `<h1>Delivery</h1><p>${o.body ?? 'Almost all deliveries take about two weeks.'}</p>` +
    `<img src="${o.img ?? '/_astro/rig.dBtJBKCH_Z9M0kK.webp'}" alt="Rig"><a href="/quote/">Quote</a>` +
    `<style>.a{color:red}</style></main><section class="qf"><h2>Quick Facts</h2></section>` +
    `<footer class="site">${o.footer ?? 'Footer v1'}</footer></body></html>`;

  it('is stable across whitespace, asset hashes, chrome, scripts and the volatile JSON-LD keys', () => {
    const base = fingerprint(page());
    expect(fingerprint(page().replace(/<p>/g, '<p>\n   '))).toBe(base);
    expect(fingerprint(page({ img: '/_astro/rig.Zz99Yy88_Q1w2E3.webp' }))).toBe(base);
    expect(fingerprint(page({ footer: 'Footer v2, new link' }))).toBe(base);
    expect(fingerprint(page({ nav: 'Home Sizes Blog' }))).toBe(base);
    expect(
      fingerprint(page({ ld: { '@type': 'WebPage', name: 'Delivery', dateModified: '2027-04-01T04:00:00.000Z', priceValidUntil: '2027-12-06' } })),
      'dateModified and priceValidUntil must not count, or every stamp would restamp',
    ).toBe(base);
  });

  it('moves on visible text, title, image swaps and real JSON-LD changes', () => {
    const base = fingerprint(page());
    expect(fingerprint(page({ body: 'Almost all deliveries take about two weeks. In winter, snow can move a date.' }))).not.toBe(base);
    expect(fingerprint(page({ title: 'Delivery guide' }))).not.toBe(base);
    expect(fingerprint(page({ img: '/_astro/new-rig.dBtJBKCH_Z9M0kK.webp' }))).not.toBe(base);
    expect(fingerprint(page({ ld: { '@type': 'WebPage', name: 'Delivery requirements' } }))).not.toBe(base);
  });

  it('strips Vite hashes that contain "_" or "-", with and without the image-service suffix', () => {
    const cases: Array<[string, string]> = [
      ['/_astro/rig.dBtJBKCH_Z9M0kK.webp', '/_astro/rig.webp'],
      ['/_astro/container-corner-block-gravel-pad.D2YR0oq__2cU06M.webp', '/_astro/container-corner-block-gravel-pad.webp'],
      ['/_astro/20ft-vs-40ft-farm-containers-comparison.Bk5mQL_A.jpg', '/_astro/20ft-vs-40ft-farm-containers-comparison.jpg'],
      ['/_astro/20ft-vs-40ft-farm-containers-comparison.Bk5mQL_A_Z1pT7ja.webp', '/_astro/20ft-vs-40ft-farm-containers-comparison.webp'],
      ['/_astro/hero.a-b_c-d_.css', '/_astro/hero.css'],
    ];
    for (const [input, out] of cases) expect(stripAssetHashes(input), input).toBe(out);
  });

  it('every hashed asset in the real build strips to its bare name', () => {
    if (!existsSync(DIST)) throw new Error(NOT_BUILT);
    const names = readdirSync(join(DIST, '_astro')).filter((n: string) => /\.(webp|avif|jpe?g|png|svg|gif|css|js)$/.test(n));
    expect(names.length).toBeGreaterThan(0);
    const unstripped = names.filter((n: string) => stripAssetHashes(`/_astro/${n}`) === `/_astro/${n}`);
    expect(unstripped, 'these /_astro/ names kept their hash, so a rebuild would re-date pages').toEqual([]);
  });

  it('ignores the Google reviews checked date but not the rating or the count', () => {
    const reviews = (s: string) => page({ body: `Almost all deliveries take about two weeks. ${s}` });
    const base = fingerprint(reviews('5.0 stars from 11 Google reviews, checked November 9, 2026'));
    expect(fingerprint(reviews('5.0 stars from 11 Google reviews, checked December 6, 2026')), 'weekly re-check, same count').toBe(base);
    expect(fingerprint(reviews('5.0 stars from 12 Google reviews, checked December 6, 2026')), 'new review').not.toBe(base);
    expect(fingerprint(reviews('4.9 stars from 11 Google reviews, checked December 6, 2026')), 'rating moved').not.toBe(base);
    expect(stripReviewCheckedDate('5.0 stars from 1 Google review, checked May 3, 2027. Profile:')).toBe(
      '5.0 stars from 1 Google review. Profile:',
    );
  });

  it('a sitewide entity edit (SAME_AS) changes no route fingerprint, on every real built page', () => {
    if (!existsSync(DIST)) throw new Error(NOT_BUILT);
    const current = `"sameAs":${JSON.stringify(SAME_AS)}`;
    const edited = `"sameAs":${JSON.stringify([...SAME_AS.slice(1), 'https://example.com/new-profile'])}`;
    let pagesWithEntities = 0;
    for (const [route, file] of builtRoutes(DIST)) {
      const html = readFileSync(file, 'utf8');
      if (!html.includes(current)) continue;
      pagesWithEntities++;
      const moved = html.split(current).join(edited);
      expect(moved, route).not.toBe(html);
      expect(fingerprint(moved), `${route}: a sameAs edit must not re-date the page`).toBe(fingerprint(html));
    }
    expect(pagesWithEntities, 'the sitewide entity nodes were not found in the build').toBeGreaterThan(50);
  });

  it('a page FAQ edit still changes that page fingerprint (page JSON-LD nodes still count)', () => {
    if (!existsSync(DIST)) throw new Error(NOT_BUILT);
    const html = readFileSync(join(DIST, 'condition', 'index.html'), 'utf8');
    const m = /"@type":"Answer","text":"([^"]{10})/.exec(html);
    expect(m, 'no FAQPage answer found on /condition/').toBeTruthy();
    const edited = html.replace(m![0], m![0].replace(m![1], `Edited: ${m![1]}`));
    expect(fingerprint(edited)).not.toBe(fingerprint(html));
  });

  it('includes the Quick Facts card and excludes the footer on a real built page', () => {
    if (!existsSync(DIST)) throw new Error(NOT_BUILT);
    const html = readFileSync(join(DIST, 'delivery', 'index.html'), 'utf8');
    const content = routeContent(html);
    expect(content).toContain('Quick Facts');
    expect(content).toContain('Almost all deliveries take about two weeks');
    expect(content).not.toMatch(/dateModified/);
    expect(content).not.toMatch(/\/_astro\/[^\s"]+\.[A-Za-z0-9_-]{8}_[A-Za-z0-9_-]+\.webp/);
  });
});

describe('route content table: a second run is a no op', () => {
  it('updateTable on unchanged fingerprints changes nothing and keeps every date', () => {
    const fps = new Map(keys.map((k) => [k, table[k].hash]));
    const next = updateTable(table, fps, '2099-01-01T00:00:00+00:00');
    expect(next.count).toBe(0);
    expect(next.routes).toEqual(table);
  });

  it('stamps only the routes whose fingerprint moved, adds new ones, drops gone ones', () => {
    const committed = {
      '/a/': { hash: 'a'.repeat(64), lastmod: '2026-10-01T10:00:00-04:00' },
      '/b/': { hash: 'b'.repeat(64), lastmod: '2026-10-01T10:00:00-04:00' },
      '/gone/': { hash: 'c'.repeat(64), lastmod: '2026-10-01T10:00:00-04:00' },
    };
    const fps = new Map([
      ['/a/', 'a'.repeat(64)],
      ['/b/', 'd'.repeat(64)],
      ['/new/', 'e'.repeat(64)],
    ]);
    const now = '2026-12-06T13:00:00-05:00';
    const next = updateTable(committed, fps, now);
    expect(next.routes['/a/'].lastmod).toBe('2026-10-01T10:00:00-04:00');
    expect(next.routes['/b/']).toEqual({ hash: 'd'.repeat(64), lastmod: now });
    expect(next.routes['/new/']).toEqual({ hash: 'e'.repeat(64), lastmod: now });
    expect(next.removed).toEqual(['/gone/']);
    const again = updateTable(next.routes, fps, '2026-12-07T09:00:00-05:00');
    expect(again.count, 'the second run must change nothing').toBe(0);
  });

  it('writes stamps in the one form the table accepts', () => {
    expect(isoWithOffset(new Date('2026-12-06T18:14:40Z'))).toMatch(ISO_WITH_OFFSET);
  });
});

describe('route content table: --stamp', () => {
  const now = new Date('2026-12-06T20:00:00Z');
  it('defaults to now and accepts a past instant in the table form', () => {
    expect(resolveStamp([], now)).toEqual({ stamp: isoWithOffset(now) });
    expect(resolveStamp(['--stamp', '2026-12-06T13:36:53-05:00'], now)).toEqual({ stamp: '2026-12-06T13:36:53-05:00' });
  });
  it('refuses a missing, malformed or future stamp', () => {
    for (const argv of [['--stamp'], ['--stamp', '2026-12-06'], ['--stamp', '2026-12-06T13:36:53Z'], ['--stamp', '2026-12-07T00:00:00-05:00']]) {
      expect(resolveStamp(argv, now), argv.join(' ')).toHaveProperty('error');
    }
  });
  it('a stamp dates only the routes whose fingerprint moved', () => {
    const committed = {
      '/a/': { hash: 'a'.repeat(64), lastmod: '2026-10-01T00:00:00+00:00' },
      '/b/': { hash: 'b'.repeat(64), lastmod: '2026-10-02T00:00:00+00:00' },
    };
    const fps = new Map([['/a/', 'a'.repeat(64)], ['/b/', 'c'.repeat(64)]]);
    const next = updateTable(committed, fps, '2026-12-06T13:36:53-05:00');
    expect(next.changed).toEqual(['/b/']);
    expect(next.routes['/a/'].lastmod).toBe('2026-10-01T00:00:00+00:00');
    expect(next.routes['/b/'].lastmod).toBe('2026-12-06T13:36:53-05:00');
  });
});

describe('route content table: the build reads data, never git or a clock', () => {
  it('lastmodFor answers from the table for real routes', () => {
    for (const route of ['/', '/delivery/', '/locations/ohio/dayton-shipping-containers/', '/blog/wind-and-water-tight-explained/']) {
      expect(table[route], route).toBeTruthy();
      expect(lastmodFor(`https://steelboxdirect.com${route}`)).toBe(table[route].lastmod);
    }
  });

  it('omits rather than invents when a URL is not in the table', () => {
    expect(lastmodFor('https://steelboxdirect.com/no-such-page/')).toBeUndefined();
  });

  it('the render path spawns no process', () => {
    for (const rel of ['src/lib/seo/sitemapLastmod.mjs', 'src/lib/seo/lastmodResolve.mjs']) {
      const src = readFileSync(join(REPO_ROOT, rel), 'utf8');
      expect(src, rel).not.toMatch(/node:child_process|['"]child_process['"]/);
      expect(src, rel).not.toMatch(/exec(File)?Sync|spawnSync/);
    }
  });
});

#!/usr/bin/env node
/**
 * scripts/generate-route-lastmod.mjs   (npm run generate:route-lastmod)
 *
 * Dates every prerendered route by its CONTENT (owner rule 2026-12-06) and writes exactly one file,
 * src/data/routeContent.json: route path -> { hash, lastmod }.
 *
 * WHAT IT DOES
 *   1. Builds the site (npm run build), unless --no-build is passed and dist/ is already current.
 *   2. Fingerprints every prerendered route from the built HTML (scripts/route-content.mjs: title,
 *      meta description, body text, links, images, JSON-LD minus volatile keys; chrome excluded).
 *   3. Compares each fingerprint with the committed table. A route whose fingerprint moved, or that
 *      is new, gets lastmod = now and its new hash. A route whose fingerprint held keeps its date.
 *      A route no longer built is dropped.
 *      --stamp <ISO> uses that instant instead of now, for a change that happened earlier than this
 *      run saw it (an automated commit landed before the table was regenerated). It changes only the
 *      date written; which routes are stamped is still decided by their fingerprints alone.
 *   4. Writes the table only if something changed. --check writes nothing and exits 1 when the table
 *      is stale, which is what CI and the guard use.
 *
 * WHY THE CLOCK IS READ HERE AND NOWHERE ELSE. The table records WHEN content changed, and the only
 * honest witness of that is a run that sees the change. So this script, and only this script, reads
 * the clock, and only for routes whose rendered content actually moved. The render path (astro
 * config, src/lib/seo/sitemapLastmod.mjs, src/lib/seo/lastmodResolve.mjs, the schema builder) never
 * reads a clock; it reads this table. src/lib/compliance/sitemap-lastmod-guard.test.ts and
 * webpage-datemodified-guard.test.ts scan for that.
 *
 * WHY A SECOND RUN IS A NO OP. The dates this script writes feed back into the built HTML (sitemap
 * <lastmod>, JSON-LD dateModified). The fingerprint excludes exactly those (VOLATILE_LD_KEYS in
 * scripts/route-content.mjs; the sitemap is not a route), so writing new dates cannot change any
 * fingerprint, and the next run finds nothing to stamp.
 *
 * WHO RUNS IT. A developer before pushing any change that alters a page (the pre-push gate blocks a
 * stale table), and the daily geo pricing harvest and the Google reviews entry workflows, after their
 * data change, so a price move, a reviews block that ages out, or the Nov 1 / Apr 1 winter delivery
 * notice flip is dated the day it happens. The harvest runs this every day, not only on price moves,
 * because some content changes with the calendar and no commit.
 *
 * Previous design (until 2026-12-06): src/data/routeLastmod.mjs, the last git commit touching each
 * route's page module. Retired because it both understated (data modules never counted) and, when
 * widened to imported modules, overstated (one shared file moved thirty pages).
 */

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fingerprintBuild } from './route-content.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, '..');

/** Shape version of the table. 2 = content fingerprints (1 was the git file table). */
export const SCHEMA_VERSION = 2;

/** The only file this script writes, repo relative. */
export const TABLE_PATH = 'src/data/routeContent.json';

export const DIST_DIR = join(REPO_ROOT, 'dist');

/** The one lastmod form the table and its guards accept: seconds precision with a numeric offset. */
export const ISO_WITH_OFFSET = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/;

/** An instant in ISO_WITH_OFFSET form, in the local zone of the machine running the script. */
export function isoWithOffset(date) {
  const pad = (n) => String(Math.abs(Math.trunc(n))).padStart(2, '0');
  const off = -date.getTimezoneOffset();
  const sign = off >= 0 ? '+' : '-';
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}` +
    `${sign}${pad(off / 60)}:${pad(off % 60)}`
  );
}

/** The committed table's routes, or {} when it does not exist yet. */
export function readTable(path = join(REPO_ROOT, TABLE_PATH)) {
  if (!existsSync(path)) return {};
  const parsed = JSON.parse(readFileSync(path, 'utf8'));
  return parsed?.routes ?? {};
}

/** Valid JSON, one route per line and sorted, so a diff reads as "which pages changed". */
export function renderTable(routes) {
  const keys = Object.keys(routes).sort();
  const lines = keys.map((k, i) => {
    const { hash, lastmod } = routes[k];
    return `    ${JSON.stringify(k)}: { "hash": ${JSON.stringify(hash)}, "lastmod": ${JSON.stringify(lastmod)} }${i < keys.length - 1 ? ',' : ''}`;
  });
  return `{\n  "schemaVersion": ${SCHEMA_VERSION},\n  "routes": {\n${lines.join('\n')}\n  }\n}\n`;
}

/**
 * Pure: the next table given the committed one, this build's fingerprints and the stamp to use for
 * routes that changed. Exported so the no-op property is unit tested without a build.
 */
/**
 * @param {Record<string, {hash: string, lastmod: string}>} committed
 * @param {Map<string, string>} fingerprints
 * @param {string} nowIso
 * @returns {{routes: Record<string, {hash: string, lastmod: string}>, changed: string[], added: string[], removed: string[], count: number}}
 */
export function updateTable(committed, fingerprints, nowIso) {
  /** @type {Record<string, {hash: string, lastmod: string}>} */
  const routes = {};
  /** @type {string[]} */
  const changed = [];
  /** @type {string[]} */
  const added = [];
  for (const [route, hash] of fingerprints) {
    const prev = committed[route];
    if (!prev) {
      routes[route] = { hash, lastmod: nowIso };
      added.push(route);
    } else if (prev.hash !== hash) {
      routes[route] = { hash, lastmod: nowIso };
      changed.push(route);
    } else {
      routes[route] = { hash: prev.hash, lastmod: prev.lastmod };
    }
  }
  const removed = Object.keys(committed).filter((r) => !fingerprints.has(r)).sort();
  return { routes, changed, added, removed, count: changed.length + added.length + removed.length };
}

/**
 * The instant to stamp changed routes with: --stamp <ISO> when given, else now. A stamp must be in
 * the table's one accepted form, a real instant, and not in the future (a lastmod ahead of the clock
 * claims a change that has not happened).
 * @param {string[]} argv
 * @param {Date} now
 * @returns {{ stamp: string } | { error: string }}
 */
export function resolveStamp(argv, now = new Date()) {
  const i = argv.indexOf('--stamp');
  if (i === -1) return { stamp: isoWithOffset(now) };
  const value = argv[i + 1];
  if (!value || !ISO_WITH_OFFSET.test(value)) {
    return { error: `--stamp needs an instant like 2026-12-06T13:36:53-05:00, got ${value ?? 'nothing'}` };
  }
  const t = Date.parse(value);
  if (Number.isNaN(t)) return { error: `--stamp ${value} is not a real instant` };
  if (t > now.getTime()) return { error: `--stamp ${value} is in the future` };
  return { stamp: value };
}

async function main(argv = process.argv.slice(2)) {
  const check = argv.includes('--check');
  const noBuild = argv.includes('--no-build') || check;
  const log = (line) => console.error(`route-lastmod: ${line}`);
  const stampArg = resolveStamp(argv);
  if ('error' in stampArg) {
    log(`${stampArg.error}. Nothing written.`);
    return 1;
  }

  if (!noBuild) {
    log('building the site so every route can be fingerprinted from its real output...');
    const r = spawnSync('npm', ['run', 'build'], { cwd: REPO_ROOT, stdio: ['ignore', 'inherit', 'inherit'] });
    if (r.status !== 0) {
      log('the build failed, so nothing can be fingerprinted. Nothing has been written.');
      return 1;
    }
  }
  if (!existsSync(DIST_DIR)) {
    log('dist/ does not exist. Run without --no-build, or npm run build first. Nothing written.');
    return 1;
  }

  const fingerprints = fingerprintBuild(DIST_DIR);
  if (fingerprints.size < 30) {
    log(`only ${fingerprints.size} routes in dist/, which is not a whole build. Nothing written.`);
    return 1;
  }
  const committed = readTable();
  const next = updateTable(committed, fingerprints, stampArg.stamp);

  for (const r of next.changed) log(`  changed  ${r}`);
  for (const r of next.added) log(`  new      ${r}`);
  for (const r of next.removed) log(`  dropped  ${r}`);

  if (next.count === 0) {
    log(`already current: ${fingerprints.size} routes, no content changed, nothing to write.`);
    return 0;
  }
  if (check) {
    log(`${TABLE_PATH} is stale in ${next.count} routes: their built content differs from the table.`);
    log('fix: npm run generate:route-lastmod, then commit the result.');
    return 1;
  }
  writeFileSync(join(REPO_ROOT, TABLE_PATH), renderTable(next.routes), 'utf8');
  log(`wrote ${TABLE_PATH}: ${fingerprints.size} routes, ${next.count} entries changed.`);
  return 0;
}

// Only run when executed directly, never when imported by a guard.
if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  main().then(
    (code) => process.exit(code),
    (err) => {
      console.error(`route-lastmod: unhandled failure: ${err?.stack ?? err}`);
      process.exit(1);
    },
  );
}

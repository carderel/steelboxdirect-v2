/**
 * PRUNE UNREFERENCED IMAGE ORIGINALS FROM dist/_astro (audit item 14a, 2026-12-09).
 *
 * THE DEFECT. Every source image under src/assets that a page renders through astro:assets was being
 * shipped twice: the optimized WebP the page actually uses, and the untouched original (2 to 5 MB
 * JPGs, 74 files, about 200 MB of the ~228 MB dist). No HTML, XML, CSS or client script referenced the
 * originals; only the worker manifest's static asset list did. They were still publicly fetchable,
 * including the heroes of unpublished drafts, and before 2026-12-09 several carried C2PA metadata.
 *
 * THE CAUSE. astro 4.16 deletes an original that nothing references outside image processing, but
 * only for static output: node_modules/astro/dist/assets/build/generate.js guards the unlink with
 * `!env.isSSR`, and output 'hybrid' counts as server-like (isServerLikeOutput). It keeps them because
 * a server-rendered page could hand one to the runtime /_image endpoint. This site has one
 * server-rendered page (/price/), and the rule below keeps anything the worker code references.
 *
 * THE RULE. After the build, a raster file in <client>/_astro is deleted only when its file name
 * appears in no other built file: not in any HTML, XML, CSS, JS, JSON, Markdown twin, _headers or
 * _redirects, and not in any worker chunk. The ONE file excluded from the search is the worker
 * manifest (manifest_*.mjs), whose "assets" list names every emitted file by construction and so can
 * never tell a used file from an unused one. A worker chunk that imports an image (for example the
 * pricing data module's interim photo) keeps that image. Deleting an asset the manifest lists is
 * harmless: _routes.json excludes /_astro/* from the worker, so Cloudflare Pages serves those paths
 * statically and a pruned name is a plain 404 exactly as a never-emitted one would be.
 *
 * This prunes; it never rewrites a reference, never touches public/ files, and never touches a file
 * outside _astro. src/lib/images/pruneUnreferencedImages.test.ts covers the rule.
 */
import { readdir, readFile, stat, unlink } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Raster extensions eligible for pruning. SVG is excluded: it is text and often inlined by name. */
export const PRUNABLE_EXT = /\.(jpe?g|png|webp|avif|gif|tiff?)$/i;

/** Binary files never searched for references (they cannot contain a usable URL). */
const BINARY_EXT = /\.(jpe?g|png|webp|avif|gif|tiff?|ico|woff2?|ttf|otf|eot|glb|gltf|bin|wasm|mp4|webm|zip|pdf)$/i;

/** The worker manifest: lists every emitted asset by construction, so it is not evidence of use. */
export const isWorkerManifest = (path) => /(^|[\\/])manifest_[^\\/]*\.mjs$/.test(path);

async function walk(dir, out = []) {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    const p = join(dir, e.name);
    if (e.isDirectory()) await walk(p, out);
    else if (e.isFile()) out.push(p);
  }
  return out;
}

/**
 * Pure decision: given the candidate image paths and the text of every other built file, return the
 * candidates whose file name occurs in none of those texts.
 * @param {string[]} candidates absolute paths of raster files in _astro
 * @param {{ path: string, text: string }[]} texts every searchable built file except the manifest
 */
export function selectUnreferenced(candidates, texts) {
  return candidates.filter((c) => {
    const name = basename(c);
    return !texts.some((t) => t.path !== c && t.text.includes(name));
  });
}

/**
 * Find (and unless dryRun, delete) unreferenced originals. roots: every directory holding built
 * output to search (client dir, and the server dir when it is separate). The _astro folder searched
 * for candidates is <clientDir>/_astro.
 */
export async function pruneUnreferencedImages({ clientDir, searchRoots, dryRun = false }) {
  const astroDir = join(clientDir, '_astro');
  const roots = [...new Set([clientDir, ...searchRoots])];
  const files = [...new Set((await Promise.all(roots.map((r) => walk(r)))).flat())];
  const candidates = files.filter((f) => f.startsWith(astroDir) && PRUNABLE_EXT.test(f));
  const texts = [];
  for (const f of files) {
    if (BINARY_EXT.test(f) || isWorkerManifest(f)) continue;
    texts.push({ path: f, text: await readFile(f, 'utf-8') });
  }
  const prunable = selectUnreferenced(candidates, texts);
  let bytes = 0;
  for (const f of prunable) {
    bytes += (await stat(f)).size;
    if (!dryRun) await unlink(f);
  }
  return { candidates: candidates.length, pruned: prunable, bytes };
}

/** Astro integration wrapper. Runs after every other build:done step has written its files. */
export function pruneUnreferencedImagesIntegration() {
  let serverDir = null;
  return {
    name: 'sbd-prune-unreferenced-images',
    hooks: {
      'astro:config:done': ({ config }) => {
        serverDir = config.build?.server ? fileURLToPath(config.build.server) : null;
      },
      'astro:build:done': async ({ dir, logger }) => {
        const clientDir = fileURLToPath(dir);
        const searchRoots = serverDir ? [serverDir] : [];
        const { candidates, pruned, bytes } = await pruneUnreferencedImages({ clientDir, searchRoots });
        logger.info(
          `pruned ${pruned.length} of ${candidates} raster files in _astro that nothing references (${(bytes / 1048576).toFixed(1)} MiB)`,
        );
      },
    },
  };
}

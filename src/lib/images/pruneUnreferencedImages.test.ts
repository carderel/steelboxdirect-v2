import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  isWorkerManifest,
  pruneUnreferencedImages,
  selectUnreferenced,
} from './pruneUnreferencedImages.mjs';

describe('selectUnreferenced', () => {
  const t = (path: string, text: string) => ({ path, text });
  it('keeps an image named in any searched text, prunes the rest', () => {
    const out = selectUnreferenced(
      ['/d/_astro/a.X1.jpg', '/d/_astro/b.X2.jpg', '/d/_astro/c.X3.png'],
      [t('/d/index.html', '<img src="/_astro/a.X1.jpg">'), t('/d/x.css', 'url(/_astro/c.X3.png)')],
    );
    expect(out).toEqual(['/d/_astro/b.X2.jpg']);
  });
  it('counts a srcset entry as a reference', () => {
    const out = selectUnreferenced(['/d/_astro/a_1.webp'], [t('/d/p.html', 'srcset="/_astro/a_1.webp 400w"')]);
    expect(out).toEqual([]);
  });
});

describe('isWorkerManifest', () => {
  it('matches only the worker manifest', () => {
    expect(isWorkerManifest('/d/_worker.js/manifest_C8ppHZej.mjs')).toBe(true);
    expect(isWorkerManifest('/d/_worker.js/chunks/pricing_DYkrSkTe.mjs')).toBe(false);
    expect(isWorkerManifest('/d/manifest.json')).toBe(false);
  });
});

describe('pruneUnreferencedImages on a fixture build', () => {
  function fixture() {
    const root = mkdtempSync(join(tmpdir(), 'sbd-prune-'));
    mkdirSync(join(root, '_astro'));
    mkdirSync(join(root, '_worker.js', 'chunks'), { recursive: true });
    mkdirSync(join(root, 'blog', 'post'), { recursive: true });
    const img = (n: string) => writeFileSync(join(root, '_astro', n), Buffer.alloc(10));
    ['used.A.jpg', 'used.A_x1.webp', 'orphan.B.jpg', 'worker-only.C.jpg', 'manifest-only.D.png', 'icon.E.svg'].forEach(img);
    writeFileSync(join(root, 'blog', 'post', 'index.html'), '<img src="/_astro/used.A_x1.webp"><a href="/_astro/used.A.jpg">');
    writeFileSync(join(root, '_worker.js', 'chunks', 'pricing_Q.mjs'), 'const p = "/_astro/worker-only.C.jpg";');
    writeFileSync(
      join(root, '_worker.js', 'manifest_Z.mjs'),
      '"assets":["/_astro/used.A.jpg","/_astro/orphan.B.jpg","/_astro/worker-only.C.jpg","/_astro/manifest-only.D.png"]',
    );
    return root;
  }

  it('prunes only rasters that nothing but the manifest names, and keeps worker-referenced ones', async () => {
    const root = fixture();
    const r = await pruneUnreferencedImages({ clientDir: root, searchRoots: [join(root, '_worker.js')] });
    expect(r.pruned.map((p: string) => p.split('/').pop()).sort()).toEqual(['manifest-only.D.png', 'orphan.B.jpg']);
    expect(readdirSync(join(root, '_astro')).sort()).toEqual(['icon.E.svg', 'used.A.jpg', 'used.A_x1.webp', 'worker-only.C.jpg']);
  });

  it('dryRun deletes nothing', async () => {
    const root = fixture();
    const r = await pruneUnreferencedImages({ clientDir: root, searchRoots: [], dryRun: true });
    expect(r.pruned.length).toBe(2);
    expect(existsSync(join(root, '_astro', 'orphan.B.jpg'))).toBe(true);
  });
});

describe('wiring', () => {
  it('astro.config registers the prune integration', () => {
    const cfg = readFileSync(join(process.cwd(), 'astro.config.mjs'), 'utf8');
    expect(cfg).toContain('pruneUnreferencedImagesIntegration()');
  });
});

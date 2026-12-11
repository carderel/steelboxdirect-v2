/**
 * Title-length guard for the pages SEO report 3 (2026-10-06) flagged as "Title Too Long".
 *
 * Search results truncate past ~60 characters, so each page's literal `title=` prop must stay
 * at or under 60 once HTML entities are decoded (`&` counts as one character, which is how the
 * scanner measures it after decoding). Blog posts are covered separately: `seoTitle` in
 * src/content/config.ts carries a `.max(60)` Zod constraint, so an over-long override fails the build.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const PAGES = [
  'src/pages/index.astro',
  'src/pages/about/index.astro',
  'src/pages/ai-info/index.astro',
  'src/pages/blog/index.astro',
  'src/pages/container-certification-guide/index.astro',
  'src/pages/for/homeowners/index.astro',
  'src/pages/locations/index.astro',
  'src/pages/price/index.astro',
  // Audit item 12 (2026-12-09): was 25 characters with no "shipping" and no brand.
  'src/pages/size/calculator.astro',
];

describe('page titles fit in 60 characters', () => {
  for (const rel of PAGES) {
    it(rel, () => {
      const src = readFileSync(join(process.cwd(), rel), 'utf8');
      const title = src.match(/\n\s+title="([^"]+)"/)?.[1] ?? '';
      expect(title.length).toBeGreaterThanOrEqual(30);
      expect(title.length).toBeLessThanOrEqual(60);
    });
  }

  // Owner 2026-12-09 (audit item 10): the homepage title must carry the exact phrase "Shipping
  // Containers for Sale" and all four home states, within 60 characters, keeping "| Steel Box Direct"
  // only if it fits. It cannot: the phrase, "OH, IN, KY & WV" and the brand need 61 characters with
  // single spaces and no separator, so the owner-approved fallback drops the brand from the title.
  // The brand stays in og:site_name and the Organization schema. This replaces the earlier
  // "keeps the brand" assertion, which the owner's ruling superseded.
  it('the homepage title leads with Shipping Containers for Sale and names OH, IN, KY & WV', () => {
    const src = readFileSync(join(process.cwd(), 'src/pages/index.astro'), 'utf8');
    const title = src.match(/\n\s+title="([^"]+)"/)?.[1] ?? '';
    expect(title).toContain('Shipping Containers for Sale');
    expect(title).toContain('OH, IN, KY & WV');
    expect(title.length).toBeLessThanOrEqual(60);
  });

  it('the homepage still names the brand in og:site_name', () => {
    const src = readFileSync(join(process.cwd(), 'src/layouts/BaseLayout.astro'), 'utf8');
    expect(src).toContain('<meta property="og:site_name" content="Steel Box Direct" />');
  });
});

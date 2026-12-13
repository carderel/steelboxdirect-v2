/**
 * Priced titles and meta descriptions (owner approved 2026-12-13). See priceTitles.ts.
 * Pinned: the figure is the feed-derived national average, never typed; titles fit 60 and metas
 * fit 155 even at a five digit figure (by falling back to the priceless text); the primary keyword
 * leads; the disclaimer rides in every priced meta; no dashes; and the pages hand the JSON-LD
 * builder their original priceless text.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { priceBySlug, formatPrice } from '../../data/pricing';
import { containers } from '../../data/containers';
import { productSeo, hubSeo, hubFromPrice, pricedTitle, pricedMeta, TITLE_MAX, META_MAX, META_DISCLAIMER } from './priceTitles';
import { buildPageSchema } from '../schema/buildPageSchema';

const ROOT = join(import.meta.dirname, '..', '..', '..');
const read = (rel: string) => readFileSync(join(ROOT, rel), 'utf8');
const DASHES = /[\u2014\u2013]/;
const PRODUCT_SLUGS = ['20-foot-shipping-container', '40-foot-shipping-container', '40-foot-high-cube-container'];
const HUB_FALLBACK = { title: 'Hub title', description: 'Hub description' };

afterEach(() => vi.restoreAllMocks());

describe('product pages', () => {
  for (const slug of PRODUCT_SLUGS) {
    const c = containers.find((x) => x.slug === slug)!;
    it(`${slug}: priced from pricing.ts, within limits, keyword first`, () => {
      const seo = productSeo(slug, c.seo);
      const figure = formatPrice(priceBySlug[slug].price);
      expect(seo.title).toContain(`from ${figure}`);
      expect(seo.title.length).toBeLessThanOrEqual(TITLE_MAX);
      expect(seo.description).toContain(`from ${figure} (${META_DISCLAIMER})`);
      expect(seo.description.length).toBeLessThanOrEqual(META_MAX);
      expect(seo.title).toMatch(/^(Used 20ft|Used 40ft|40-Foot High Cube) Shipping Container for Sale from \$/);
      expect(seo.title + seo.description).not.toMatch(DASHES);
    });
  }

  it('fits the limits at a five digit figure', () => {
    for (const lead of ['Used 20ft Shipping Container for Sale', '40-Foot High Cube Shipping Container for Sale', 'Used Shipping & Storage Containers for Sale']) {
      expect(pricedTitle(lead, 99990).length).toBeLessThanOrEqual(TITLE_MAX);
    }
    for (const lead of ['Used 40ft High Cube container', 'Used 20ft, 40ft and High Cube containers']) {
      expect(pricedMeta(lead, 99990).length).toBeLessThanOrEqual(META_MAX);
    }
  });

  it('returns the original pair for a slug with no price', () => {
    const fallback = { title: 'T', description: 'D' };
    expect(productSeo('no-such-container', fallback)).toBe(fallback);
  });
});

describe('the for-sale hub', () => {
  it('uses the lowest of the three averages', () => {
    const lowest = Math.min(...PRODUCT_SLUGS.map((s) => priceBySlug[s].price));
    expect(hubFromPrice()).toBe(lowest);
    const seo = hubSeo(HUB_FALLBACK);
    expect(seo.title).toBe(`Used Shipping & Storage Containers for Sale from ${formatPrice(lowest)}`);
    expect(seo.title.length).toBeLessThanOrEqual(TITLE_MAX);
    expect(seo.description).toContain(META_DISCLAIMER);
    expect(seo.description.length).toBeLessThanOrEqual(META_MAX);
  });
});

describe('no hand-typed figure and no JSON-LD price from the titles', () => {
  it('the module types no dollar figure', () => {
    expect(read('src/lib/seo/priceTitles.ts')).not.toMatch(/\$\s*[0-9]/);
  });

  it('both pages pass their priceless text to the schema builder', () => {
    const product = read('src/pages/shipping-containers-for-sale/[slug].astro');
    expect(product).toContain('schemaTitle={c.seo.title} schemaDescription={c.seo.description}');
    const hub = read('src/pages/shipping-containers-for-sale/index.astro');
    expect(hub).toContain('schemaTitle={baseSeo.title}');
    expect(hub).toContain('schemaDescription={baseSeo.description}');
    expect(read('src/layouts/BaseLayout.astro')).toContain('title: schemaTitle ?? title');
  });

  it('the priceless product seo text carries no dollar figure, so WebPage and Product nodes gain none', () => {
    for (const slug of PRODUCT_SLUGS) {
      const c = containers.find((x) => x.slug === slug)!;
      expect(c.seo.title + c.seo.description).not.toContain('$');
      const built = buildPageSchema({
        page: { kind: 'product', container: c, price: priceBySlug[slug], specs: [] } as any,
        url: `https://steelboxdirect.com/shipping-containers-for-sale/${slug}/`,
        title: c.seo.title,
        description: c.seo.description,
      } as any);
      const webPage = built.graph.find((n: any) => n['@type'] === 'WebPage') as any;
      expect(webPage.name).not.toContain('$');
      expect(webPage.description).not.toContain('$');
    }
  });
});

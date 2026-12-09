/**
 * Guards for the city page "for sale" layer (2026-12-09). See forSale.ts.
 *
 * The load-bearing assertion is the FAQ sentence rule (owner decision 2026-12-09): any FAQPage
 * JSON-LD answer on a city page that carries a dollar figure must carry, IN THE SAME SENTENCE, the
 * named ZIP, the effective date, the words "average starting price" and the disclaimer "your quote
 * may be more or less". Structured data is quoted without the page around it, so the conditions have
 * to travel with the number.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cities } from '../../data/cities';
import { centroidBySlug } from '../../data/geoCentroids';
import { geoPricing } from '../../data/geoPricing';
import { effectiveSinceLabel } from '../../data/pricing';
import { buildPageSchema } from '../schema/buildPageSchema';
import {
  CITY_PRICE_FAQ_IN_SCHEMA,
  CITY_PRICE_FAQ_SKU,
  cityPriceFaq,
  citySaleHeading,
  joinAnd,
  metroAvailableSkus,
  saleSizePhrase,
} from './forSale';

const REPO_ROOT = import.meta.dirname ? join(import.meta.dirname, '..', '..', '..') : process.cwd();
const TEMPLATE = readFileSync(join(REPO_ROOT, 'src/pages/locations/[state]/[citySlug].astro'), 'utf8');
const SELF_SRC = readFileSync(join(REPO_ROOT, 'src/lib/cityPage/forSale.ts'), 'utf8');

const DASHES = /[\u2014\u2013]/;
const DOLLAR = /\$\s?[0-9][0-9,]*/;
const DISCLAIMER = 'your quote may be more or less';

/** Sentences, split on terminal punctuation followed by a space and a capital. Dates keep their commas. */
const sentences = (text: string): string[] => text.split(/(?<=[.!?])\s+(?=[A-Z])/);

/** Every FAQPage answer text in a built graph. */
function faqAnswers(graph: unknown): string[] {
  const out: string[] = [];
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) node.forEach(walk);
    else if (node && typeof node === 'object') {
      const obj = node as Record<string, unknown>;
      if (obj['@type'] === 'Answer' && typeof obj.text === 'string') out.push(obj.text);
      Object.values(obj).forEach(walk);
    }
  };
  walk(graph);
  return out;
}

describe('city price FAQ: switch and wiring', () => {
  it('is ON by owner decision 2026-12-09 (change this test in the same commit as the flag)', () => {
    expect(CITY_PRICE_FAQ_IN_SCHEMA).toBe(true);
  });

  it('feeds the same entry to the JSON-LD and to the visible FAQ in the template', () => {
    expect(TEMPLATE).toContain('cityPriceFaq(c.slug, c.city)');
    expect(TEMPLATE).toMatch(/CITY_PRICE_FAQ_IN_SCHEMA && priceFaq \? \[priceFaq\] : \[\]/);
    expect(TEMPLATE).toContain('...schemaPriceFaq');
    expect(TEMPLATE).toContain('{priceFaq.q}');
    expect(TEMPLATE).toContain('{priceFaq.a}');
  });

  it('carries no em or en dash, and types no dollar figure, in the helper', () => {
    expect(SELF_SRC).not.toMatch(DASHES);
    expect(SELF_SRC).not.toMatch(DOLLAR);
  });
});

describe('city price FAQ: one self-contained sentence', () => {
  for (const c of cities) {
    const faq = cityPriceFaq(c.slug, c.city);
    const centroid = centroidBySlug[c.slug];
    const record = geoPricing[c.slug];
    const sku = record?.skus[CITY_PRICE_FAQ_SKU];
    const priceable = Boolean(centroid?.publish && record && sku?.available);

    it(`${c.slug}: entry exists exactly when the metro has a committed, available figure`, () => {
      expect(Boolean(faq)).toBe(priceable);
    });

    if (!faq || !sku || !centroid) continue;

    it(`${c.slug}: the answer is one sentence carrying every condition`, () => {
      expect(sentences(faq.a)).toHaveLength(1);
      expect(faq.a).toContain(`ZIP ${centroid.zip}`);
      expect(faq.a).toContain(effectiveSinceLabel(sku.effectiveSince));
      expect(faq.a).toContain('average starting price');
      expect(faq.a).toContain('20ft');
      expect(faq.a).toContain(`ZIP ${centroid.zip}, the ZIP at the population center of the ${c.city} metro area, is $`);
      // The ZIP must never read as if it sat inside the city (owner review 2026-12-09).
      expect(faq.a).not.toContain(`(${c.city}`);
      expect(faq.a).toContain(DISCLAIMER);
      expect(faq.a).toContain(`$${sku.delivered.toLocaleString('en-US')}`);
      expect(faq.a).not.toMatch(DASHES);
    });
  }

  it('omits the entry for an unpublished metro rather than falling back (Charlotte today)', () => {
    expect(centroidBySlug['charlotte-shipping-containers'].publish).toBe(false);
    expect(cityPriceFaq('charlotte-shipping-containers', 'Charlotte')).toBeNull();
    expect(cityPriceFaq('no-such-metro', 'Nowhere')).toBeNull();
  });
});

describe('FAQPage JSON-LD: a dollar figure never travels without its conditions', () => {
  for (const c of cities) {
    it(`${c.slug}: every answer with a $ figure has ZIP, date and disclaimer in the same sentence`, () => {
      const faq = cityPriceFaq(c.slug, c.city);
      const faqs = [{ q: 'Placeholder?', a: 'Plain answer.' }, ...(CITY_PRICE_FAQ_IN_SCHEMA && faq ? [faq] : [])];
      const graph = buildPageSchema({
        url: `https://steelboxdirect.com/locations/${c.stateSlug}/${c.slug}/`,
        title: c.seo.title,
        description: c.seo.description,
        breadcrumbs: [{ name: 'Home', path: '/' }, { name: c.city }],
        page: { kind: 'city', city: c, faqs },
      }).graph;
      const zip = centroidBySlug[c.slug]?.zip ?? '';
      const priced = faqAnswers(graph).flatMap(sentences).filter((s) => DOLLAR.test(s));
      if (CITY_PRICE_FAQ_IN_SCHEMA && faq) expect(priced.length).toBeGreaterThan(0);
      for (const s of priced) {
        expect(s, 'ZIP').toContain(`ZIP ${zip}`);
        expect(s, 'date').toMatch(/\b(?:January|February|March|April|May|June|July|August|September|October|November|December) \d{1,2}, \d{4}\b/);
        expect(s, 'disclaimer').toContain(DISCLAIMER);
        expect(s, 'basis').toContain('average starting price');
      }
    });
  }
});

describe('sale subheading sizes come from the feed', () => {
  it('names exactly the sizes the feed marks available for a publishing metro', () => {
    for (const c of cities) {
      const heading = citySaleHeading(c.saleHeading, c.slug);
      const skus = metroAvailableSkus(c.slug);
      if (!c.saleHeading) {
        expect(heading).toBeUndefined();
        continue;
      }
      if (skus.length === 0) expect(heading).toBe(`${c.saleHeading}.`);
      else expect(heading).toBe(`${c.saleHeading}: ${saleSizePhrase(c.slug)}.`);
    }
  });

  it('joins lists without a serial comma', () => {
    expect(joinAnd([])).toBe('');
    expect(joinAnd(['a'])).toBe('a');
    expect(joinAnd(['a', 'b'])).toBe('a and b');
    expect(joinAnd(['a', 'b', 'c'])).toBe('a, b and c');
  });
});

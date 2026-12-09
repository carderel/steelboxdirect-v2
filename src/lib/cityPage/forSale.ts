/**
 * CITY PAGE "FOR SALE" HELPERS (2026-12-09, owner-approved city-page for-sale build).
 *
 * Three things live here so the HTML city page, its markdown twin and the city records in
 * src/data/cities.ts all read them from one place:
 *
 *   1. Which container sizes a metro can supply, read from the daily feed, never typed. A size named
 *      in a city subheading or meta description is a claim that the metro can deliver it, and that is
 *      a fact about the feed on the day of the build, not about the copy. Gated exactly like the price
 *      block: the metro needs its publish flag in geoCentroids.ts AND a feed record in geoPricing.ts.
 *      An unpublished or unpriced metro names no sizes at all rather than guessing.
 *
 *   2. The city price FAQ entry. ONE self-contained sentence carrying every condition, so no
 *      excerpt can separate the figure from them: the effective date, the size, the words "average
 *      starting price", the named delivered-to ZIP with its population-centroid basis, the figure and
 *      "your quote may be more or less". Generated from the feed through the pricing helpers, never
 *      typed. The identical string is the visible answer and the FAQPage JSON-LD answer.
 *
 *   3. CITY_PRICE_FAQ_IN_SCHEMA, the one switch that decides whether that entry reaches the FAQPage
 *      JSON-LD. ON by owner decision 2026-12-09 (relayed by the coordinator the same day), on the
 *      condition that the answer is the single sentence above. A metro with no committed, available
 *      figure for CITY_PRICE_FAQ_SKU gets no entry at all, visible or in schema, never a fallback.
 *
 * Runtime imports are data modules only. This file never imports src/data/cities.ts at runtime, so
 * cities.ts can import it without a cycle.
 */
import { centroidBySlug } from '../../data/geoCentroids';
import { geoPricing, geoSkuKeys, type GeoSkuKey } from '../../data/geoPricing';
import { formatPrice, effectiveSinceLabel } from '../../data/pricing';

/**
 * OWNER DECISION 2026-12-09: the city price FAQ answer goes into the FAQPage JSON-LD, as the single
 * self-contained sentence built below. Set to false to keep the entry visible-only. forSale.test.ts
 * pins this value, so changing it means changing the test in the same commit.
 */
export const CITY_PRICE_FAQ_IN_SCHEMA = true;

/** The one size the price FAQ quotes. No committed, available figure for it means no FAQ entry. */
export const CITY_PRICE_FAQ_SKU: GeoSkuKey = '20ftCargo';

/** How each SKU is named in a size list. The high cube is a 40ft box, so its length word is 40ft. */
const SIZE_WORDS: Record<GeoSkuKey, { name: string; length: string }> = {
  '20ftCargo': { name: '20ft', length: '20ft' },
  '40ftStandard': { name: '40ft', length: '40ft' },
  '40ftStandardHC': { name: '40ft high cube', length: '40ft' },
};

/** "a", "a and b", "a, b and c". No serial comma, matching the site copy. */
export function joinAnd(items: string[]): string {
  if (items.length <= 1) return items[0] ?? '';
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/**
 * The SKUs a metro can supply today, in feed order. Empty when the metro does not publish, has no
 * feed record, or has no centroid entry. Same two-part gate as the price block on the city page.
 */
export function metroAvailableSkus(slug: string): GeoSkuKey[] {
  const centroid = centroidBySlug[slug];
  if (!centroid || !centroid.publish) return [];
  const record = geoPricing[slug];
  if (!record) return [];
  return geoSkuKeys.filter((k) => record.skus[k].available);
}

/** Every available size by name, e.g. "20ft, 40ft and 40ft high cube". Empty string when none. */
export function saleSizePhrase(slug: string): string {
  return joinAnd(metroAvailableSkus(slug).map((k) => SIZE_WORDS[k].name));
}

/** The distinct lengths available, e.g. "20ft and 40ft". Empty string when none. */
export function saleLengthPhrase(slug: string): string {
  const lengths = metroAvailableSkus(slug).map((k) => SIZE_WORDS[k].length);
  return joinAnd([...new Set(lengths)]);
}

/**
 * The rendered subheading: the per-city base (which must name no size) plus the feed's sizes.
 * Undefined when the record has no base, so the template renders no subheading at all.
 */
export function citySaleHeading(base: string | undefined, slug: string): string | undefined {
  if (!base) return undefined;
  const sizes = saleSizePhrase(slug);
  return sizes ? `${base}: ${sizes}.` : `${base}.`;
}

/** The question. One wording, shared by the visible FAQ and the JSON-LD. */
export function cityPriceFaqQuestion(city: string): string {
  return `How much is a shipping container in ${city}?`;
}

/**
 * The answer: one sentence, every condition inside it. Every value is read from the feed record for
 * this metro and formatted through src/data/pricing.ts (formatPrice, effectiveSinceLabel). The basis
 * clause names the METRO, never the city, because a centroid ZIP is often outside city limits
 * (Detroit prices from 48072, which is Berkley). Wording set by owner review 2026-12-09.
 */
export function cityPriceFaqSentence(args: {
  city: string;
  zip: string;
  sizeLabel: string;
  delivered: number;
  effectiveSince: string;
}): string {
  const { city, zip, sizeLabel, delivered, effectiveSince } = args;
  return (
    `As of ${effectiveSinceLabel(effectiveSince)}, the average starting price for a ${sizeLabel} used shipping container ` +
    `delivered to ZIP ${zip}, the ZIP at the population center of the ${city} metro area, is ${formatPrice(delivered)}; ` +
    `your quote may be more or less.`
  );
}

/**
 * The complete FAQ entry for a city, or null. Null when the metro does not publish, has no centroid
 * ZIP, has no feed record, or has no available figure for CITY_PRICE_FAQ_SKU. Same gate as the price
 * block, plus the per-size condition.
 */
export function cityPriceFaq(slug: string, city: string): { q: string; a: string } | null {
  const centroid = centroidBySlug[slug];
  if (!centroid || !centroid.publish || !centroid.zip) return null;
  const record = geoPricing[slug];
  if (!record) return null;
  const sku = record.skus[CITY_PRICE_FAQ_SKU];
  if (!sku || !sku.available || !Number.isFinite(sku.delivered) || !sku.effectiveSince) return null;
  return {
    q: cityPriceFaqQuestion(city),
    a: cityPriceFaqSentence({
      city,
      zip: centroid.zip,
      sizeLabel: SIZE_WORDS[CITY_PRICE_FAQ_SKU].name,
      delivered: sku.delivered,
      effectiveSince: sku.effectiveSince,
    }),
  };
}

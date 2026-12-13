/**
 * PRICE IN TITLES AND META DESCRIPTIONS (owner approved 2026-12-13).
 *
 * Price intent money pages may name the average starting price in their <title> and meta
 * description. Scope is deliberately narrow: the three product pages and the
 * /shipping-containers-for-sale/ hub, the pages whose body already prints the same national average
 * beside its "average starting price ... more or less" disclaimer. NOT city pages (a city figure
 * needs a named ZIP, a date and a disclaimer that a title cannot carry), not the homepage title, and
 * not /cost/ or /conex-boxes-for-sale/ (neither body shows the national average with that
 * disclaimer, so a title figure would be a claim the page does not back).
 *
 * Every figure is read from src/data/pricing.ts at build time, never typed. When a title or a
 * description would run past its limit (a five digit figure, say), the builder returns the page's
 * original priceless text rather than a truncated one, so the limits cannot be broken by the feed.
 *
 * JSON-LD is NOT given these strings. Pages pass their original title and description to the schema
 * builder through BaseLayout's schemaTitle / schemaDescription, so no structured data node gains a
 * price it did not already carry.
 */
import { priceBySlug, formatPrice } from '../../data/pricing';

/** Same limit as src/lib/compliance/title-length-guard.test.ts. */
export const TITLE_MAX = 60;
/** Search snippets cut meta descriptions at roughly this length. */
export const META_MAX = 155;

/** The disclaimer, in the meta description's own words. Matches the on-page wording. */
export const META_DISCLAIMER = 'average starting price; your quote may be more or less';

/** Primary keyword first, then the figure. Keyed by product slug. */
const PRODUCT_COPY: Record<string, { title: string; meta: string }> = {
  '20-foot-shipping-container': { title: 'Used 20ft Shipping Container for Sale', meta: 'Used 20ft shipping container' },
  '40-foot-shipping-container': { title: 'Used 40ft Shipping Container for Sale', meta: 'Used 40ft shipping container' },
  // "& Storage" is dropped from the priced form: with it the title cannot fit 60 characters.
  '40-foot-high-cube-container': { title: '40-Foot High Cube Shipping Container for Sale', meta: 'Used 40ft High Cube container' },
};

const META_TAIL = 'Delivered within 250 miles of Cincinnati.';

export function pricedTitle(lead: string, price: number): string {
  return `${lead} from ${formatPrice(price)}`;
}

export function pricedMeta(lead: string, price: number): string {
  return `${lead} from ${formatPrice(price)} (${META_DISCLAIMER}). ${META_TAIL}`;
}

/** Use the priced text only when it fits; otherwise the original. */
function fit(priced: string, original: string, max: number): string {
  return priced.length <= max ? priced : original;
}

/**
 * Title and description for a product page. `fallback` is the page's original seo pair
 * (src/data/containers.ts), returned unchanged when the slug has no price or no priced copy.
 */
export function productSeo(slug: string, fallback: { title: string; description: string }): { title: string; description: string } {
  const price = priceBySlug[slug];
  const copy = PRODUCT_COPY[slug];
  if (!price || !copy) return fallback;
  return {
    title: fit(pricedTitle(copy.title, price.price), fallback.title, TITLE_MAX),
    description: fit(pricedMeta(copy.meta, price.price), fallback.description, META_MAX),
  };
}

/** The lowest of the three national averages, the honest "from" figure for the hub. */
export function hubFromPrice(): number {
  return Math.min(...Object.values(priceBySlug).map((p) => p.price));
}

export function hubSeo(fallback: { title: string; description: string }): { title: string; description: string } {
  const from = hubFromPrice();
  return {
    title: fit(pricedTitle('Used Shipping & Storage Containers for Sale', from), fallback.title, TITLE_MAX),
    description: fit(pricedMeta('Used 20ft, 40ft and High Cube containers', from), fallback.description, META_MAX),
  };
}

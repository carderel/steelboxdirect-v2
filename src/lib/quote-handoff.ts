/**
 * /price/ TO /quote/ HANDOFF (audit item 6, 2026-12-09).
 *
 * A visitor who has just priced a ZIP on /price/ should not have to type that ZIP, or pick the size,
 * again on /quote/. Every quote link on /price/ is built here, and /quote/ reads the ZIP back with
 * quoteZipFromParam. No client state, no storage: the values travel in the URL only.
 *
 * The two pages use different size vocabularies. /price/ submits 20, 40 and 40hc (SIZE_PARAM in
 * src/lib/pricing/zipPrice.ts); the /quote/ size select takes 20ft, 40ft and 40ft_hc. Passing the
 * /price/ value straight through would be silently ignored by /quote/, so it is mapped here.
 * src/lib/quote-handoff.test.ts holds both sides of the mapping against the real modules and markup.
 *
 * This module is deliberately dependency free: /quote/ imports it into its client script, and it must
 * not drag the pricing data in with it.
 */

/** /price/ size param value -> /quote/ size_preference option value. */
export const QUOTE_SIZE_FROM_PRICE_PARAM: Readonly<Record<string, string>> = {
  '20': '20ft',
  '40': '40ft',
  '40hc': '40ft_hc',
};

/**
 * The /quote/ size value for a /price/ size param, or undefined. An own-key check, so an inherited
 * name such as ?size=constructor, toString or __proto__ never resolves to an Object.prototype member.
 */
export function quoteSizeFromPriceParam(raw: string | null | undefined): string | undefined {
  return typeof raw === 'string' && Object.hasOwn(QUOTE_SIZE_FROM_PRICE_PARAM, raw)
    ? QUOTE_SIZE_FROM_PRICE_PARAM[raw]
    : undefined;
}

/** A 5 digit US ZIP, or null. Anything else (ZIP+4, letters, blanks) is dropped, never guessed at. */
export function quoteZipFromParam(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const zip = raw.trim();
  return /^[0-9]{5}$/.test(zip) ? zip : null;
}

/**
 * The /quote/ URL for a /price/ visitor. zip is included only when it is a valid 5 digit ZIP; size
 * only when it is a /price/ size value with a /quote/ equivalent. With neither, the bare /quote/.
 */
export function quoteHrefFromPrice(opts: { zip?: string | null; priceSize?: string | null }): string {
  const params = new URLSearchParams();
  const zip = quoteZipFromParam(opts.zip ?? null);
  if (zip) params.set('zip', zip);
  const size = quoteSizeFromPriceParam(opts.priceSize);
  if (size) params.set('size', size);
  const qs = params.toString();
  return qs ? `/quote/?${qs}` : '/quote/';
}

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { QUOTE_SIZE_FROM_PRICE_PARAM, quoteHrefFromPrice, quoteSizeFromPriceParam, quoteZipFromParam } from './quote-handoff';
import { SIZE_PARAM, sizeSkuFromParam } from './pricing/zipPrice';

const ROOT = join(__dirname, '..', '..');
const quoteSrc = readFileSync(join(ROOT, 'src/pages/quote/index.astro'), 'utf8');
const priceSrc = readFileSync(join(ROOT, 'src/pages/price/index.astro'), 'utf8');

/** The option values of the /quote/ #size_preference select, read from the markup itself. */
function quoteSizeOptions(): string[] {
  const m = quoteSrc.match(/<select id="size_preference"[^>]*>([\s\S]*?)<\/select>/);
  if (!m) throw new Error('size_preference select not found in quote/index.astro');
  return [...m[1].matchAll(/<option value="([^"]*)"/g)].map((x) => x[1]).filter(Boolean);
}

describe('/price/ to /quote/ size mapping', () => {
  it('maps exactly the /price/ size values', () => {
    expect(Object.keys(QUOTE_SIZE_FROM_PRICE_PARAM).sort()).toEqual(Object.keys(SIZE_PARAM).sort());
  });

  it('maps 20, 40 and 40hc to 20ft, 40ft and 40ft_hc', () => {
    expect(QUOTE_SIZE_FROM_PRICE_PARAM).toEqual({ '20': '20ft', '40': '40ft', '40hc': '40ft_hc' });
  });

  it('every mapped value is a real /quote/ size option', () => {
    const options = quoteSizeOptions();
    for (const v of Object.values(QUOTE_SIZE_FROM_PRICE_PARAM)) expect(options).toContain(v);
  });

  it('every mapped value is one the /quote/ script accepts from ?size=', () => {
    const m = quoteSrc.match(/const sizeMap[^=]*=\s*(\{[^}]*\})/);
    expect(m).not.toBeNull();
    for (const v of Object.values(QUOTE_SIZE_FROM_PRICE_PARAM)) expect(m![1]).toContain(`'${v}'`);
  });
});

describe('quoteZipFromParam', () => {
  it('accepts a 5 digit ZIP, trimmed', () => {
    expect(quoteZipFromParam('45202')).toBe('45202');
    expect(quoteZipFromParam(' 45202 ')).toBe('45202');
  });
  it.each([null, undefined, '', '4520', '452021', '45202-1234', 'abcde', '45 02', '<b>1</b>', 12345])(
    'rejects %s',
    (v) => expect(quoteZipFromParam(v)).toBeNull(),
  );
});

describe('quoteHrefFromPrice', () => {
  it('carries a valid ZIP and the mapped size', () => {
    expect(quoteHrefFromPrice({ zip: '45202', priceSize: '20' })).toBe('/quote/?zip=45202&size=20ft');
    expect(quoteHrefFromPrice({ zip: '40202', priceSize: '40' })).toBe('/quote/?zip=40202&size=40ft');
    expect(quoteHrefFromPrice({ zip: '25701', priceSize: '40hc' })).toBe('/quote/?zip=25701&size=40ft_hc');
  });
  it('omits size for All sizes or an unknown size', () => {
    expect(quoteHrefFromPrice({ zip: '45202', priceSize: '' })).toBe('/quote/?zip=45202');
    expect(quoteHrefFromPrice({ zip: '45202', priceSize: '10' })).toBe('/quote/?zip=45202');
  });
  it('omits an invalid ZIP but keeps the size', () => {
    expect(quoteHrefFromPrice({ zip: 'abc', priceSize: '40hc' })).toBe('/quote/?size=40ft_hc');
  });
  it('falls back to the bare /quote/', () => {
    expect(quoteHrefFromPrice({})).toBe('/quote/');
    expect(quoteHrefFromPrice({ zip: null, priceSize: null })).toBe('/quote/');
  });
});

describe('/price/ wiring', () => {
  it('has no bare /quote/ link left; every quote CTA goes through quoteHrefFromPrice', () => {
    expect(priceSrc).not.toMatch(/href="\/quote\/"/);
    expect(priceSrc).toContain('quoteHrefFromPrice(');
  });
  it('/quote/ prefills #delivery_zip through the shared validator', () => {
    expect(quoteSrc).toContain('quoteZipFromParam(');
    expect(quoteSrc).toMatch(/getElementById\('delivery_zip'\)/);
  });
});

describe('size params never resolve to inherited object members (review 2026-12-13)', () => {
  for (const bad of ['constructor', 'toString', '__proto__', 'hasOwnProperty', 'valueOf']) {
    it(`?size=${bad}`, () => {
      expect(quoteSizeFromPriceParam(bad)).toBeUndefined();
      expect(sizeSkuFromParam(bad)).toBeNull();
      expect(quoteHrefFromPrice({ zip: '45202', priceSize: bad })).toBe('/quote/?zip=45202');
    });
  }
  it('still maps the real values', () => {
    expect(quoteSizeFromPriceParam('40hc')).toBe('40ft_hc');
    expect(sizeSkuFromParam('20')).toBe('20ftCargo');
    expect(sizeSkuFromParam('')).toBeNull();
    expect(sizeSkuFromParam(null)).toBeNull();
  });
});

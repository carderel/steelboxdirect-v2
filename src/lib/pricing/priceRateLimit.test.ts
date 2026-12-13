import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  PRICE_RATE_LIMIT_MAX,
  PRICE_RATE_LIMIT_WINDOW_MS,
  PRICE_RATE_LIMIT_MESSAGE,
  priceLookupGate,
  resetPriceRateLimitForTests,
} from './priceRateLimit';
import { DASHES } from './feedRow.mjs';

const REPO_ROOT = join(import.meta.dirname, '..', '..', '..');
const PAGE = readFileSync(join(REPO_ROOT, 'src/pages/price/index.astro'), 'utf8');
const ip = (v: string) => new Headers({ 'CF-Connecting-IP': v });

beforeEach(() => resetPriceRateLimitForTests());

describe('/price/ lookup rate limit', () => {
  it('is 30 lookups per 10 minutes per IP', () => {
    expect(PRICE_RATE_LIMIT_MAX).toBe(30);
    expect(PRICE_RATE_LIMIT_WINDOW_MS).toBe(600_000);
  });

  it('lets 30 lookups through, limits the 31st with a Retry-After, and frees up after the window', () => {
    for (let i = 0; i < 30; i++) expect(priceLookupGate(ip('203.0.113.9'), 1000 + i)).toEqual({ limited: false });
    const over = priceLookupGate(ip('203.0.113.9'), 2000);
    expect(over.limited).toBe(true);
    if (over.limited) {
      expect(over.retryAfterSeconds).toBeGreaterThan(0);
      expect(over.retryAfterSeconds).toBeLessThanOrEqual(600);
    }
    expect(priceLookupGate(ip('203.0.113.9'), 1000 + PRICE_RATE_LIMIT_WINDOW_MS).limited).toBe(false);
  });

  it('limits per IP, not globally', () => {
    for (let i = 0; i < 30; i++) priceLookupGate(ip('203.0.113.9'), 1000);
    expect(priceLookupGate(ip('203.0.113.9'), 1000).limited).toBe(true);
    expect(priceLookupGate(ip('198.51.100.4'), 1000).limited).toBe(false);
  });

  it('never limits a request without CF-Connecting-IP', () => {
    for (let i = 0; i < 100; i++) expect(priceLookupGate(new Headers(), 1000).limited).toBe(false);
  });

  it('does not share a counter with /api/submit-quote', async () => {
    const sq = await import('../../pages/api/submit-quote');
    expect(sq.RATE_LIMIT_MAX).toBe(6);
    for (let i = 0; i < 7; i++) expect(priceLookupGate(ip('203.0.113.50'), 1000).limited).toBe(false);
  });

  it('has a message with no dash characters and no dollar figure', () => {
    expect(PRICE_RATE_LIMIT_MESSAGE).not.toMatch(DASHES);
    expect(PRICE_RATE_LIMIT_MESSAGE).not.toMatch(/\$/);
  });
});

describe('/price/ wires the gate before the feed and never caches a 429', () => {
  it('checks the gate only for a valid zip param, before lookupZipPrice', () => {
    const gateAt = PAGE.indexOf('priceLookupGate(Astro.request.headers)');
    const validAt = PAGE.indexOf('zip = target.zip;');
    const lookupAt = PAGE.indexOf('await lookupZipPrice(');
    expect(gateAt).toBeGreaterThan(validAt);
    expect(lookupAt).toBeGreaterThan(gateAt);
    // The lookup only runs from the intro state, which a rate limited request has left.
    expect(PAGE).toMatch(/if \(zip && view === 'intro'\)/);
  });

  it('answers 429 with Retry-After and no-store', () => {
    expect(PAGE).toContain('Astro.response.status = 429;');
    expect(PAGE).toContain("Astro.response.headers.set('Retry-After'");
    expect(PAGE).toMatch(/if \(view === 'rate-limited'\) \{\s*cacheControl = 'no-store';/);
  });
});

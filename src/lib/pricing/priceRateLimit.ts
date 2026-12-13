// src/lib/pricing/priceRateLimit.ts
//
// Per IP limit on /price/ lookups that would call the pricing feed (2026-12-13). Only a request with a
// valid ?zip= counts: the bare page, a guessed ZIP and a bad ZIP shape never reach this gate. Keyed on
// CF-Connecting-IP, the same key /api/submit-quote uses, through the same shared limiter. With no
// CF-Connecting-IP (local dev without the header, tests) there is no key and no limit.
//
// Over the limit the page does NOT call the feed. It renders a normal page with status 429, a
// Retry-After header, Cache-Control no-store, a friendly message and the callback form, so the
// visitor can still reach Doug.
//
// No em dash and no en dash anywhere in this file, and no apostrophes in comments.

import { createRateLimiter } from '../rateLimit';

export const PRICE_RATE_LIMIT_MAX = 30;
export const PRICE_RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;

/** The visible line on the rate limited view. */
export const PRICE_RATE_LIMIT_MESSAGE =
  'You have checked a lot of ZIPs in the last few minutes, so we have paused instant prices for this connection for a little while. Leave your number below and Doug will price it for you, or call.';

const limiter = createRateLimiter({ max: PRICE_RATE_LIMIT_MAX, windowMs: PRICE_RATE_LIMIT_WINDOW_MS, maxKeys: 5000 });

export type PriceGate = { limited: false } | { limited: true; retryAfterSeconds: number };

/**
 * Call once per request that has a valid zip param, BEFORE any feed lookup. Records the hit and says
 * whether this request is over the limit.
 */
export function priceLookupGate(headers: Headers, now = Date.now()): PriceGate {
  const ip = headers.get('CF-Connecting-IP');
  if (!ip) return { limited: false };
  if (!limiter.over(ip, now)) return { limited: false };
  return { limited: true, retryAfterSeconds: limiter.retryAfterSeconds(ip, now) };
}

export function resetPriceRateLimitForTests(): void {
  limiter.reset();
}

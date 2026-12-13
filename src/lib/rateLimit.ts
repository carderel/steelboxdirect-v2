// src/lib/rateLimit.ts
//
// In memory, per Worker instance, sliding window rate limiter keyed on a string (the callers use
// CF-Connecting-IP, which Cloudflare's edge sets and overwrites on any client-sent copy).
//
// Extracted from /api/submit-quote (F3, 2026-12-11) so /price/ can reuse it (2026-12-13). Limits are
// unchanged for submit-quote: a request over the limit is rejected and NOT recorded, every other
// request is recorded, and the key map is capped by dropping the least recently seen key. A rejected
// request still counts as seen (code review fix, 2026-12-13): its key moves to the recently seen end, so a busy
// key that keeps hitting the limit is not the first one evicted when the map is full, which would
// hand it a fresh window.
//
// BEST EFFORT ONLY. Cloudflare spreads requests over many instances, so each instance counts on its
// own. Edge rules (WAF rate limiting) are the real control; this only blunts a burst on one instance.
//
// No em dash and no en dash anywhere in this file.

export interface RateLimiter {
  /** Records this hit and says whether it is over the limit. A rejected hit is not recorded. */
  over(key: string, now?: number): boolean;
  /** Seconds until the oldest hit in the window expires, for a Retry-After header. At least 1. */
  retryAfterSeconds(key: string, now?: number): number;
  /** Empties the map. Tests only. */
  reset(): void;
}

export function createRateLimiter(opts: { max: number; windowMs: number; maxKeys?: number }): RateLimiter {
  const { max, windowMs } = opts;
  const maxKeys = opts.maxKeys ?? 5000;
  const recent = new Map<string, number[]>();

  const live = (key: string, now: number) => (recent.get(key) ?? []).filter((t) => t > now - windowMs);

  return {
    over(key, now = Date.now()) {
      const hits = live(key, now);
      if (hits.length >= max) {
        // Not recorded, but re-inserted so Map order still says this key was just seen.
        recent.delete(key);
        recent.set(key, hits);
        return true;
      }
      hits.push(now);
      // Re-insert so Map order is least recently seen first, then cap memory by dropping the oldest.
      recent.delete(key);
      recent.set(key, hits);
      if (recent.size > maxKeys) {
        const oldest = recent.keys().next().value;
        if (oldest !== undefined) recent.delete(oldest);
      }
      return false;
    },
    retryAfterSeconds(key, now = Date.now()) {
      const hits = live(key, now);
      if (hits.length === 0) return 1;
      return Math.max(1, Math.ceil((hits[0] + windowMs - now) / 1000));
    },
    reset() {
      recent.clear();
    },
  };
}

import { describe, it, expect } from 'vitest';
import { createRateLimiter } from './rateLimit';

describe('createRateLimiter', () => {
  it('allows max hits in the window, then rejects without recording the rejected hit', () => {
    const l = createRateLimiter({ max: 3, windowMs: 1000 });
    expect([l.over('a', 0), l.over('a', 1), l.over('a', 2)]).toEqual([false, false, false]);
    expect(l.over('a', 3)).toBe(true);
    expect(l.over('a', 4)).toBe(true);
    // The first hit (t=0) leaves the window at t=1000, so exactly one slot opens.
    expect(l.over('a', 1000)).toBe(false);
    expect(l.over('a', 1000)).toBe(true);
  });

  it('counts each key on its own', () => {
    const l = createRateLimiter({ max: 1, windowMs: 1000 });
    expect(l.over('a', 0)).toBe(false);
    expect(l.over('b', 0)).toBe(false);
    expect(l.over('a', 0)).toBe(true);
  });

  it('reports Retry-After as the seconds until the oldest hit leaves the window, at least 1', () => {
    const l = createRateLimiter({ max: 1, windowMs: 600_000 });
    l.over('a', 0);
    expect(l.retryAfterSeconds('a', 0)).toBe(600);
    expect(l.retryAfterSeconds('a', 599_500)).toBe(1);
    expect(l.retryAfterSeconds('nobody', 0)).toBe(1);
  });

  it('caps memory by dropping the least recently seen key', () => {
    const l = createRateLimiter({ max: 1, windowMs: 1000, maxKeys: 2 });
    l.over('a', 0);
    l.over('b', 0);
    l.over('c', 0); // evicts a
    expect(l.over('a', 0)).toBe(false);
  });

  it('a rejected key moves to the recently seen end and is not evicted first', () => {
    const l = createRateLimiter({ max: 1, windowMs: 1000, maxKeys: 2 });
    l.over('busy', 0); // recorded
    l.over('b', 1); // recorded; order busy, b
    expect(l.over('busy', 2)).toBe(true); // rejected, order now b, busy
    l.over('c', 3); // evicts b, not busy
    expect(l.over('busy', 4)).toBe(true); // still limited: its window survived
    expect(l.over('b', 5)).toBe(false); // b was evicted, so it starts fresh
  });

  it('reset empties every key', () => {
    const l = createRateLimiter({ max: 1, windowMs: 1000 });
    l.over('a', 0);
    l.reset();
    expect(l.over('a', 0)).toBe(false);
  });
});

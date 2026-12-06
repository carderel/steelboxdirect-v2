import { describe, it, expect } from 'vitest';
import { isWinterDeliveryWindow, WINTER_DELIVERY_NOTICE } from './seasonalNotices';

// Noon UTC is the same calendar date in America/New_York, so these test the window edges only.
const d = (iso: string) => new Date(`${iso}T12:00:00Z`);

describe('winter delivery notice window', () => {
  it('is off on Oct 31', () => expect(isWinterDeliveryWindow(d('2026-10-31'))).toBe(false));
  it('is on on Nov 1', () => expect(isWinterDeliveryWindow(d('2026-11-01'))).toBe(true));
  it('is on mid-winter (Dec 25, Jan 15, Feb 29)', () => {
    expect(isWinterDeliveryWindow(d('2026-12-25'))).toBe(true);
    expect(isWinterDeliveryWindow(d('2027-01-15'))).toBe(true);
    expect(isWinterDeliveryWindow(d('2028-02-29'))).toBe(true);
  });
  it('is on on Mar 31', () => expect(isWinterDeliveryWindow(d('2027-03-31'))).toBe(true));
  it('is off on Apr 1', () => expect(isWinterDeliveryWindow(d('2027-04-01'))).toBe(false));
  it('is off mid-summer', () => expect(isWinterDeliveryWindow(d('2027-07-04'))).toBe(false));
  it('uses the Eastern date, not UTC, at the Nov 1 boundary', () => {
    // 02:00 UTC Nov 1 is still Oct 31 in New York.
    expect(isWinterDeliveryWindow(new Date('2026-11-01T02:00:00Z'))).toBe(false);
    expect(isWinterDeliveryWindow(new Date('2026-11-01T05:00:00Z'))).toBe(true);
  });
  it('carries the approved wording with no figures', () => {
    expect(WINTER_DELIVERY_NOTICE).toBe(
      'In winter, snow, ice or unsafe roads can move a delivery date, even one already booked. Holiday breaks can slow deliveries too.',
    );
    expect(WINTER_DELIVERY_NOTICE).not.toMatch(/\d|\$/);
  });
});

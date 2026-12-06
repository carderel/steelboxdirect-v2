/**
 * SEASONAL NOTICES
 * ================
 *
 * One source for the winter/holiday delivery line (owner approved 2026-12-06; supplier source:
 * Freedom Conex sales meeting 2026-12-04, logged in docs/fact-check-ledger.md under
 * "winter-delivery-line"). Every placement imports from here, so the wording and the date window
 * cannot drift between pages.
 *
 * Placement rule: the line goes right after the locked delivery copy ("Almost all deliveries take
 * about two weeks." plus the "honest window before you commit" hedge). It never replaces or edits
 * that locked copy.
 *
 * BUILD-TIME ONLY. The window is checked against the date the site is BUILT, not the date a visitor
 * loads the page. There is no client JS. This relies on the site being rebuilt regularly (the
 * pricing harvest triggers a rebuild about daily), so the line appears within about a day of
 * Nov 1 and drops within about a day of Apr 1. If the daily rebuild ever stops, the line will stay
 * in whatever state the last build left it.
 *
 * The month is read in America/New_York (the service area's time zone), not the build machine's
 * zone, so a UTC build server flips on the Eastern date.
 */

export const WINTER_DELIVERY_NOTICE =
  'In winter, snow, ice or unsafe roads can move a delivery date, even one already booked. Holiday breaks can slow deliveries too.';

const SERVICE_TIME_ZONE = 'America/New_York';

/** 1-12 month number of `date` in the service area's time zone. */
function serviceMonth(date: Date): number {
  return Number(
    new Intl.DateTimeFormat('en-US', { timeZone: SERVICE_TIME_ZONE, month: 'numeric' }).format(date),
  );
}

/** True from Nov 1 through Mar 31 inclusive (Eastern date). */
export function isWinterDeliveryWindow(date: Date): boolean {
  const m = serviceMonth(date);
  return m >= 11 || m <= 3;
}

/** Evaluated once per build. */
export const SHOW_WINTER_DELIVERY_NOTICE: boolean = isWinterDeliveryWindow(new Date());

/** The notice for this build, or '' out of season. */
export const winterDeliveryNotice: string = SHOW_WINTER_DELIVERY_NOTICE ? WINTER_DELIVERY_NOTICE : '';

/**
 * For splicing into a sentence string right after the locked copy: ' ' + notice in season, '' out
 * of season. Example: `...before you commit.${winterNoticeSuffix} Then you'll hear...`
 */
export const winterNoticeSuffix: string = SHOW_WINTER_DELIVERY_NOTICE ? ` ${WINTER_DELIVERY_NOTICE}` : '';

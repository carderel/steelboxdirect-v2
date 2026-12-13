import type { APIRoute } from 'astro';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { Resend } from 'resend';
import { exceedsRtoQuantity, RTO_BULK_SELLER_LINE } from '../../lib/rto-eligibility';
import {
  quantityLabel as sharedQuantityLabel,
  containerSizes,
  sizeSlotCount,
  sizeSummary,
  bulkDetailsText,
  bulkDetailsOneLine,
} from '../../lib/quote-quantity';
import { normalizeUsPhone, formatUsPhone, PHONE_ERROR_MESSAGE } from '../../lib/phone';
import { PHONE_DISPLAY } from '../../data/contact';
import { createRateLimiter } from '../../lib/rateLimit';

// Service area config
const CINCINNATI_LAT = 39.1031;
const CINCINNATI_LNG = -84.5120;
const SERVICE_RADIUS_MILES = 250;

interface QuoteFormData {
  // 'callback' = the product-page mini-form (name/phone/email only): email-only handling,
  // no DB insert, no scoring (the payment-intent precedent). Anything else = full quote.
  leadType?: string;
  name: string;
  email: string;
  phone: string;
  size_preference: string;
  condition_preference: string;
  primary_use: string;
  delivery_zip: string;
  site_access: string;
  receive_method?: string;
  payment_intent?: string;
  // Stored since migration 20261117030000_lead_all_fields.sql (quantity, payment_intent,
  // receive_method columns). An unknown column makes EVERY insert fail, which is how this project
  // lost 104 days of leads in June, so the insert falls back to the core columns if the new ones
  // are rejected (insertLead below). Scored, in the seller subject line and the seller email body.
  quantity?: string;
  // Since 2026-11-19: one size per container for quantity 2..4 (container 1 stays size_preference),
  // and free text for "5 or more". Optional and never required: blank extra size = not_sure. Kept
  // in raw_fields (submission + computed.sizes / computed.bulk_details) and the seller email.
  size_2?: string;
  size_3?: string;
  size_4?: string;
  bulk_details?: string;
  timeline: string;
  buyer_notes?: string;
  first_touch_source?: string;
  first_touch_medium?: string;
  landing_page?: string;
  pages_visited?: string[];
  calculator_result?: string;
  time_on_site_seconds?: number;
  referrer?: string;
  // First-touch campaign tags and ad click IDs (src/lib/attribution.ts). utm_campaign has a column;
  // the rest are kept in raw_fields. All optional: old cached forms do not send them.
  utm_campaign?: string;
  utm_term?: string;
  utm_content?: string;
  gclid?: string;
  fbclid?: string;
  msclkid?: string;
  // Callback only (2026-12-13): the short slug of the page or placement the callback came from, e.g.
  // "price-page". Printed in the callback seller email, which is the record for a callback.
  lead_source?: string;
  // Callback only (2026-12-13): one line summary of the instant price /price/ showed, built there from
  // the feed (sizes, delivered figures, ZIP, checked date). Printed in the callback seller email.
  price_context?: string;
}

// The database is a convenience; the emails are the record. Neither email may ever depend on
// Supabase being configured or reachable (F1, 2026-12-11): getSupabase() returns null instead of
// throwing, and every database call is bounded by DB_TIMEOUT_MS. Only a missing Resend key is fatal,
// because then there is no way to capture the lead at all.

/** Per database call. Two inserts (full row, then the core retry) cost at most about 8 seconds. */
export const DB_TIMEOUT_MS = 4000;

type Db = SupabaseClient;

function getResend(): Resend {
  const resendKey = import.meta.env.RESEND_API_KEY || process.env.RESEND_API_KEY;
  if (!resendKey) throw new Error('Missing environment variable: RESEND_API_KEY');
  return new Resend(resendKey);
}

let warnedNoSupabase = false;
let warnedBadSupabase = false;

// Aborts the underlying HTTP request, so a hanging database does not keep a socket open after
// withDeadline below has given up on it. A caller-supplied signal is left alone.
const timeoutFetch: typeof fetch = (input, init) =>
  fetch(input, { ...init, signal: init?.signal ?? AbortSignal.timeout(DB_TIMEOUT_MS) });

/** The service-role client, or null (logged once per instance) when either variable is missing. */
function getSupabase(): Db | null {
  const supabaseUrl = import.meta.env.PUBLIC_SUPABASE_URL || import.meta.env.SUPABASE_URL || process.env.SUPABASE_URL;
  const supabaseKey = import.meta.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !supabaseKey) {
    if (!warnedNoSupabase) {
      console.error(`API: Supabase not configured (URL:${!!supabaseUrl}, KEY:${!!supabaseKey}); leads go by email only, flagged [ACTION NEEDED].`);
      warnedNoSupabase = true;
    }
    return null;
  }
  // createClient throws on a URL that is not http(s) (e.g. a placeholder like "disabled"). That
  // throw used to escape as a 500 with no email; now it is the same email-only path as a missing
  // variable. The URL itself is never logged.
  try {
    return createClient(supabaseUrl, supabaseKey, {
      auth: { persistSession: false },
      global: { fetch: timeoutFetch },
    });
  } catch (e: any) {
    if (!warnedBadSupabase) {
      console.error(`API: Supabase client could not be created (${e?.message || e}); leads go by email only, flagged [ACTION NEEDED].`);
      warnedBadSupabase = true;
    }
    return null;
  }
}

/**
 * Settles with the promise, or rejects after `ms`. Belt to timeoutFetch's braces: it bounds the
 * whole call (including anything the client does before or after fetch), and it is what the
 * fake-timer test exercises. The timer is always cleared so it never holds the instance open.
 */
function withDeadline<T>(promise: PromiseLike<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
  });
  return Promise.race([Promise.resolve(promise), deadline]).finally(() => clearTimeout(timer));
}

/**
 * Insert a lead with every column. If that is rejected for any reason (most likely a database that
 * has not had 20261117030000_lead_all_fields.sql applied, where an unknown column fails EVERY
 * insert), retry once with the core columns only, the insert that has always worked. The extra
 * fields are then still in the seller email. Returns true when a row was written.
 */
async function insertLead(
  supabase: Db,
  coreRow: Record<string, unknown>,
  extraColumns: Record<string, unknown>,
): Promise<boolean> {
  const attempt = async (row: Record<string, unknown>): Promise<string | null> => {
    try {
      const { error } = await withDeadline(supabase.from('leads').insert(row as any), DB_TIMEOUT_MS, 'lead insert');
      return error ? error.message || String(error) : null;
    } catch (e: any) {
      return e?.message || String(e);
    }
  };
  if (Object.keys(extraColumns).length) {
    const fullError = await attempt({ ...coreRow, ...extraColumns });
    if (!fullError) return true;
    console.error('API: full lead insert failed, retrying with core columns only:', fullError);
  }
  const coreError = await attempt(coreRow);
  if (coreError) {
    console.error('API: DB insert failed (continuing to email seller):', coreError);
    return false;
  }
  if (Object.keys(extraColumns).length) {
    console.error('API: lead saved WITHOUT the extra columns (quantity, payment intent, raw_fields...); they are in the seller email only.');
  }
  return true;
}

// Order quantity, the strongest buying signal the form collects. A 20 unit order is a 50k to 120k
// purchase, so it outweighs every other factor. Current form values (2026-11-19) first; the legacy
// buckets keep their points so cached forms and rescored old leads read the same as before.
const QUANTITY_POINTS: Record<string, number> = {
  '1': 0,
  '2': 5,
  '3': 8,
  '4': 10,
  '5_plus': 20,
  // Legacy buckets (form before 2026-11-19).
  '2_4': 10,
  '5_9': 20,
  '10_19': 30,
  '20_plus': 40,
};

// Missing means a lead submitted before the field existed, or a cached form. Treat it as one unit
// in the label and as zero points in the score, never as blank or "undefined". Labels (current and
// legacy) live in src/lib/quote-quantity.ts so the reports page reads the same words.
export function quantityLabel(quantity: string | undefined): string {
  return sharedQuantityLabel(quantity);
}

/**
 * HEURISTIC, not a measurement. Catches the two ways a bulk buyer hides from the quantity field:
 * leads that predate the field entirely, and buyers who leave the select at 1 and write the real
 * number in prose ("looking for 20 to 40 units").
 *
 * Detects the word "bulk", the phrase "volume discount", or a number of 5 or more immediately
 * before container / containers / unit / units. The size guard matters: "40ft containers",
 * "20 foot containers" and "40' containers" are SIZES, and reading them as quantities would flag
 * nearly every lead. A number followed by ft / foot / feet / ' / " is therefore skipped.
 *
 * It only ever RAISES priority, never lowers it, so a false positive costs Doug one closer read
 * and a false negative costs a five figure order. Erring toward flagging is the correct trade.
 */
export function notesSuggestBulk(notes: string | undefined): boolean {
  // Optional and unvalidated: a non-string (hand-built JSON body) reads as no notes, never a throw.
  if (!notes || typeof notes !== 'string') return false;
  const text = notes.toLowerCase();
  if (/\bbulk\b/.test(text)) return true;
  if (/volume\s+discounts?\b/.test(text)) return true;
  const countBeforeUnit = /(\d+)\s*(ft\b|foot\b|feet\b|'|")?\s*(?:container|unit)s?\b/g;
  let match: RegExpExecArray | null;
  while ((match = countBeforeUnit.exec(text)) !== null) {
    // A size token between the number and the noun means the number described the box, not the order.
    if (match[2]) continue;
    if (Number(match[1]) >= 5) return true;
  }
  return false;
}

// True when this lead should jump the queue regardless of its numeric score. The notes heuristic
// counts only when the quantity field cannot already speak for itself, so a lead is never credited
// for the same signal twice.
export function isBulkLead(data: Pick<QuoteFormData, 'quantity' | 'buyer_notes'>): boolean {
  if (data.quantity === '5_plus' || data.quantity === '10_19' || data.quantity === '20_plus') return true;
  const quantityUnstated = !data.quantity || data.quantity === '1';
  return quantityUnstated && notesSuggestBulk(data.buyer_notes);
}

/**
 * QUOTE DEFAULTS (extra clicks audit, 2026-12-13). The quote form no longer asks Condition (we
 * stock one grade, Wind & Water Tight; new and Cargo Worthy are special request) and makes Primary use and Site access optional. A full quote
 * that leaves one of them out gets the value below, so scoring, both emails and the leads row (whose
 * columns are NOT NULL, and whose condition and access columns are CHECKed) always have one.
 * Only an absent or blank value is filled: anything the buyer sent is kept as sent. The buyer's
 * body is preserved untouched in raw_fields.submission, and the names of the defaulted fields go
 * to raw_fields.computed.defaulted_fields, so the record says which values were not chosen.
 * The seller email marks each defaulted field as not answered (answeredLabel below), and the buyer
 * confirmation leaves out a Condition line the buyer never chose.
 */
export const QUOTE_DEFAULTS = {
  condition_preference: 'wind_water_tight',
  primary_use: '',
  site_access: 'not_sure',
} as const;

export function applyQuoteDefaults(data: QuoteFormData): { data: QuoteFormData; defaulted: string[] } {
  const out = { ...data } as QuoteFormData & Record<string, unknown>;
  const defaulted: string[] = [];
  for (const [field, value] of Object.entries(QUOTE_DEFAULTS)) {
    const current = out[field];
    if (current === undefined || current === null || (typeof current === 'string' && !current.trim())) {
      out[field] = value;
      defaulted.push(field);
    }
  }
  return { data: out, defaulted };
}

/**
 * How the seller email shows a field that may have been defaulted. The email is the only record Doug
 * reads, so a value the buyer skipped must not look like a choice: Condition reads
 * "wind_water_tight (not answered)" (the value stored, flagged), Access and Use read "Not answered".
 */
export function answeredLabel(field: keyof typeof QUOTE_DEFAULTS, value: string, defaulted: readonly string[]): string {
  if (!defaulted.includes(field)) return value;
  return field === 'condition_preference' ? `${value} (not answered)` : 'Not answered';
}

export function calculateLeadScore(data: QuoteFormData): number {
  let score = 0;
  score += QUANTITY_POINTS[data.quantity ?? '1'] ?? 0;
  // Heuristic top-up, guarded so a lead that already declared 2 or more units cannot be paid twice.
  if ((!data.quantity || data.quantity === '1') && notesSuggestBulk(data.buyer_notes)) score += 15;
  score += data.size_preference !== 'not_sure' ? 10 : 5;
  score += data.condition_preference !== 'not_sure' ? 10 : 5;
  switch (data.timeline) {
    case 'asap': score += 20; break;
    case '1_3_months': score += 15; break;
    case '3_6_months': score += 10; break;
    // "Just researching" is what a procurement buyer collecting competitive bids picks. It was
    // worth 3, which buried the most valuable state a buyer can be in. Raised to 8.
    default: score += 8;
  }
  // Primary use is optional since 2026-12-13: a blank or missing one scores like any other use.
  const use = typeof data.primary_use === 'string' ? data.primary_use.toLowerCase() : '';
  if (use.includes('farm') || use.includes('equipment') || use.includes('agricultural')) {
    score += 15;
  } else if (use.includes('storage') || use.includes('workshop')) {
    score += 10;
  } else {
    score += 5;
  }
  if (data.site_access === 'easy') score += 5;
  else if (data.site_access === 'challenging') score += 3;
  else score += 2;
  if (typeof data.buyer_notes === 'string' && data.buyer_notes.trim().length > 10) score += 5;
  return score;
}

function getZipDistance(zip: string): number | null {
  return null;
}

// Bulk overrides the bands rather than widening them. The five historical lead scores stay
// comparable because 'Priority' / 'Standard' / 'Lower' keep their existing thresholds.
export function getPriorityLabel(score: number, bulk = false): string {
  if (bulk) return 'BULK - Priority';
  if (score >= 50) return 'Priority';
  if (score >= 30) return 'Standard';
  return 'Lower';
}

// Email-only pass-through like receive_method (self-pickup): never inserted into the DB,
// and a missing value (old cached forms) is treated as "not_sure", never a 400/500.
function isRentToOwn(data: QuoteFormData): boolean {
  return data.payment_intent === 'rent_to_own';
}

/**
 * Rent-to-own is capped at RTO_MAX_QUANTITY containers (src/lib/rto-eligibility.ts). The form
 * already blocks it above the cap, so this catches no-JS, cached and hand-built submissions. The
 * lead is NEVER rejected: payment_intent is rewritten to not_sure so the buyer email does not
 * promise an RTO application, and the returned flag puts a line in the seller email instead.
 * Lead scoring does not read payment_intent, so the score is identical either way.
 */
export function applyRtoQuantityRule(data: QuoteFormData): { data: QuoteFormData; rtoBulkRequested: boolean } {
  if (data.payment_intent === 'rent_to_own' && exceedsRtoQuantity(data.quantity)) {
    return { data: { ...data, payment_intent: 'not_sure' }, rtoBulkRequested: true };
  }
  return { data, rtoBulkRequested: false };
}

function getPaymentIntentLabel(data: QuoteFormData): string {
  switch (data.payment_intent) {
    case 'buy_outright': return 'Buy outright';
    case 'rent_to_own': return 'Rent-to-own, 12-48 months (subject to third-party approval)';
    case 'not_sure':
    case undefined:
    case '': return 'Not sure yet';
    default: return data.payment_intent;
  }
}

// Buyer-facing labels for the raw select values in /quote/. A string argument to
// String.replace() swaps only the FIRST match, so "wind_water_tight" was reaching buyers
// as "wind water_tight" and "1_3_months" as "1-3_months". Keep these in sync with the
// <option> values in src/pages/quote/index.astro. Condition stays single-grade on purpose:
// the form offers only the stocked grade, Wind and Water Tight used. New (one-trip) and Cargo
// Worthy are by special request (owner ruling 2026-10-13) and are confirmed by Doug per buyer,
// not offered as a form option.
const SIZE_LABELS: Record<string, string> = {
  '20ft': '20ft Standard',
  '40ft': '40ft Standard',
  '40ft_hc': '40ft High Cube',
  not_sure: 'Not sure yet',
};

const CONDITION_LABELS: Record<string, string> = {
  wind_water_tight: 'Wind and Water Tight (used)',
  not_sure: 'Not sure yet',
};

const TIMELINE_LABELS: Record<string, string> = {
  asap: 'As soon as possible',
  '1_3_months': '1 to 3 months',
  '3_6_months': '3 to 6 months',
  researching: 'Just researching',
};

// Any value not in the map degrades to a global underscore swap (readable, never blank),
// so adding an <option> without touching this file cannot leak "undefined" to a buyer.
function getOptionLabel(labels: Record<string, string>, value: string | undefined): string {
  if (!value) return 'Not sure yet';
  return labels[value] || value.replace(/_/g, ' ');
}

// The seller email's "Method:" line. Anything but 'pickup' (including a missing value from an old
// cached form) reads as delivery, so the stored receive_method follows the same rule.
function receiveMethodLabel(data: QuoteFormData): string {
  return data.receive_method === 'pickup' ? 'Self pick-up' : 'Tilt-bed delivery';
}

/** Click IDs the buyer arrived with, "gclid=abc, msclkid=xyz", or '' when none. */
function clickIdsLine(data: QuoteFormData): string {
  return (['gclid', 'fbclid', 'msclkid'] as const)
    .filter((k) => data[k])
    .map((k) => `${k}=${data[k]}`)
    .join(', ');
}

/**
 * The buyer's journey, keyed by the label the seller emails show it under. Shared by
 * sellerEmailFields (quote email + leads.raw_fields.email) and the callback email, so both
 * emails read the same. Term, Content, Click IDs and Referrer are present only when sent.
 * Every input is optional: a callback from an older cached page, or a browser with storage
 * blocked, sends none of them and the lines read Unknown / None / Not used instead of failing.
 */
function attributionFields(data: Partial<QuoteFormData>): Record<string, string> {
  const a: Record<string, string> = {
    Source: `${data.first_touch_source || 'Unknown'} / ${data.first_touch_medium || 'Unknown'}`,
    Campaign: data.utm_campaign || 'None',
  };
  if (data.utm_term) a.Term = data.utm_term;
  if (data.utm_content) a.Content = data.utm_content;
  const clickIds = clickIdsLine(data as QuoteFormData);
  if (clickIds) a['Click IDs'] = clickIds;
  if (data.referrer) a.Referrer = data.referrer;
  a['Landing Page'] = data.landing_page || 'Unknown';
  a['Pages Visited'] = Array.isArray(data.pages_visited) && data.pages_visited.length
    ? data.pages_visited.join(', ')
    : 'Unknown';
  a['Calculator Result'] = data.calculator_result || 'Not used';
  a['Time on Site'] = data.time_on_site_seconds ? Math.round(data.time_on_site_seconds / 60) + ' minutes' : 'Unknown';
  return a;
}

const ATTRIBUTION_LABELS = [
  'Source', 'Campaign', 'Term', 'Content', 'Click IDs', 'Referrer',
  'Landing Page', 'Pages Visited', 'Calculator Result', 'Time on Site',
] as const;

/** The ATTRIBUTION section of a seller email, rendered from attributionFields (or a map holding them). */
function attributionBlock(fields: Record<string, string>): string {
  return ['ATTRIBUTION', ...ATTRIBUTION_LABELS.filter((k) => fields[k]).map((k) => `${k}: ${fields[k]}`)].join('\n');
}

/**
 * Every value the full-quote seller email shows, keyed by the label it is shown under (the same
 * label -> value shape scripts/import-lead-emails.mjs stores for imported emails). The email body
 * is rendered FROM this map and the same map goes into leads.raw_fields.email, so anything the
 * email shows is also in the database. Optional lines (Term, Content, Click IDs, Referrer) are
 * present only when the email shows them.
 */
export function sellerEmailFields(
  data: QuoteFormData,
  score: number,
  distance: number | null,
  rtoBulkRequested: boolean,
  defaulted: readonly string[] = [],
): Record<string, string> {
  const priority = getPriorityLabel(score, isBulkLead(data));
  const inServiceArea = distance === null || distance <= SERVICE_RADIUS_MILES;
  const bulkDetails = bulkDetailsOneLine(data.bulk_details);
  const f: Record<string, string> = {
    Name: data.name,
    Email: data.email,
    // Formatted (513) 555-0123; the leads.phone column keeps the number as typed.
    Phone: formatUsPhone(data.phone) ?? data.phone,
    Quantity: quantityLabel(data.quantity),
    // Every container's size: "40ft" for one, "20ft, 40ft" or "20ft x2, 40ft" for a mixed order.
    Size: sizeSummary(containerSizes(data)),
    // The "5 or more" free text, one line so the line-based email importer reads it.
    ...(bulkDetails ? { 'Bulk details': bulkDetails } : {}),
    Condition: answeredLabel('condition_preference', data.condition_preference, defaulted),
    Use: data.primary_use && data.primary_use.trim()
      ? answeredLabel('primary_use', data.primary_use, defaulted)
      : 'Not answered',
    Timeline: data.timeline,
    'Payment intent': getPaymentIntentLabel(data),
    Location: `${data.delivery_zip}${distance ? ` (${distance}mi from Cincinnati)` : ''}`,
    'Service Area': inServiceArea ? 'Yes' : 'OUTSIDE AREA - Review',
    Access: answeredLabel('site_access', data.site_access, defaulted),
    Method: receiveMethodLabel(data),
    Notes: data.buyer_notes || 'None provided',
    // The buyer's journey, same keys in the same order as before it was factored out.
    ...attributionFields(data),
  };
  f.SCORE = `${score} - ${priority}`;
  // Banner line, same condition as rtoBanner in sendSellerNotification.
  if (isRentToOwn(data)) f.Banner = 'PAYMENT INTENT: RENT-TO-OWN (subject to third-party approval)';
  else if (rtoBulkRequested) f.Banner = RTO_BULK_SELLER_LINE;
  return f;
}

/**
 * The size part of the seller subject. One container (and every legacy bucket) reads exactly as
 * before, the bare size code. 2..4 lists every size with the unit count, "20ft, 40ft (2 units)";
 * "5 or more" reads "40ft (5+ units)".
 */
export function subjectSizePart(data: QuoteFormData): string {
  const slots = sizeSlotCount(data.quantity);
  if (slots > 1) return `${sizeSummary(containerSizes(data))} (${slots} units)`;
  if (data.quantity === '5_plus') return `${data.size_preference} (5+ units)`;
  return data.size_preference;
}

/**
 * For email subjects: CR/LF collapsed to one space, so a hand-built body can never split a subject
 * across header lines. Applied to every buyer-supplied value that reaches a subject.
 */
export function oneLine(v: unknown): string {
  return String(v ?? '').replace(/[\r\n]+/g, ' ');
}

/** The seller email subject. Both prefixes are independent and can stack. */
export function sellerSubject(data: QuoteFormData, score: number, dbSaved: boolean): string {
  return `${dbSaved ? '' : '[ACTION NEEDED] '}${isBulkLead(data) ? '[BULK] ' : ''}New Quote Request - ${oneLine(data.name)} - ${oneLine(subjectSizePart(data))} - Score: ${score}`;
}

// Text columns must accept whatever arrives: a non-string becomes its JSON text, and NUL bytes
// (which Postgres rejects in text and jsonb) are stripped. Empty means null.
function asText(v: unknown): string | null {
  if (v === undefined || v === null || v === '') return null;
  const t = typeof v === 'string' ? v : JSON.stringify(v);
  return t.replace(/\u0000/g, '') || null;
}

// Deep copy with every NUL stripped from strings, so jsonb never rejects the payload.
function jsonSafe(v: unknown): unknown {
  if (typeof v === 'string') return v.replace(/\u0000/g, '');
  if (Array.isArray(v)) return v.map(jsonSafe);
  if (v && typeof v === 'object') {
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k.replace(/\u0000/g, ''), jsonSafe(x)]));
  }
  return v;
}

/**
 * The columns added by 20261117030000_lead_all_fields.sql, for a full-quote lead. `submitted` is the
 * body exactly as parsed (before the rent-to-own quantity rule rewrites payment_intent); `data` is
 * what the email and scoring used. Stored values follow the email: a missing quantity is '1', a
 * missing payment intent 'not_sure', anything but pickup 'delivery'; the untouched originals stay
 * in raw_fields.submission.
 */
export function leadExtraColumns(
  submitted: unknown,
  data: QuoteFormData,
  score: number,
  distance: number | null,
  rtoBulkRequested: boolean,
  defaulted: string[] = [],
): Record<string, unknown> {
  const bulk = isBulkLead(data);
  const priorityLabel = getPriorityLabel(score, bulk);
  const inServiceArea = distance === null || distance <= SERVICE_RADIUS_MILES;
  return {
    quantity: asText(data.quantity) ?? '1',
    payment_intent: asText(data.payment_intent) ?? 'not_sure',
    receive_method: data.receive_method === 'pickup' ? 'pickup' : 'delivery',
    rto_bulk_requested: rtoBulkRequested,
    utm_campaign: asText(data.utm_campaign),
    priority_label: priorityLabel,
    raw_fields: jsonSafe({
      origin: 'live_form',
      submission: submitted,
      computed: {
        lead_score: score,
        priority_label: priorityLabel,
        bulk,
        notes_suggest_bulk: notesSuggestBulk(typeof data.buyer_notes === 'string' ? data.buyer_notes : undefined),
        rto_bulk_requested: rtoBulkRequested,
        payment_intent_effective: data.payment_intent ?? null,
        // One size per container (blank extra = not_sure) and the "5 or more" free text.
        sizes: containerSizes(data),
        bulk_details: bulkDetailsText(data.bulk_details) ?? null,
        in_service_area: inServiceArea,
        distance_miles: distance,
        service_radius_miles: SERVICE_RADIUS_MILES,
        time_on_site_seconds: data.time_on_site_seconds ?? null,
        seller_subject: sellerSubject(data, score, true),
        received_at: new Date().toISOString(),
        // Fields the buyer left out that QUOTE_DEFAULTS filled (empty when none were).
        defaulted_fields: defaulted,
      },
      email: sellerEmailFields(data, score, distance, rtoBulkRequested, defaulted),
    }),
    import_source: null,
  };
}

// Reply-to (F2, 2026-12-11, owner-confirmed). Buyer emails come from noreply@ but tell the buyer to
// "reply to this email", so their reply_to is Doug unless BUYER_REPLY_TO says otherwise. Seller
// emails reply to the buyer, so Doug can answer a lead straight from the alert.
export const DEFAULT_BUYER_REPLY_TO = 'doug@steelboxdirect.com';

/**
 * A deliberately simple address check for reply_to: a string of at most 254 characters, no
 * whitespace (so no CR/LF header injection), none of , ; < > " ( ) [ ] \ (so never a second
 * address or a display name), exactly one @, a non-empty local part and a dotted domain.
 */
export function isSafeReplyTo(v: unknown): v is string {
  if (typeof v !== 'string' || !v || v.length > 254) return false;
  if (/[\s,;<>"()[\]\\]/.test(v)) return false;
  const parts = v.split('@');
  if (parts.length !== 2 || !parts[0]) return false;
  return /^[^.]+(\.[^.]+)+$/.test(parts[1]);
}

/**
 * BUYER_REPLY_TO, read like SELLER_EMAIL (static import.meta.env, then process.env), plus the
 * Cloudflare runtime env when locals carries it. An unusable value falls back to the default.
 * Like every import.meta.env value here, a change in the Cloudflare dashboard needs a rebuild.
 */
function buyerReplyTo(locals: unknown): string {
  const rt = (locals as { runtime?: { env?: Record<string, string | undefined> } } | undefined)?.runtime?.env || {};
  const configured: unknown = import.meta.env.BUYER_REPLY_TO || process.env.BUYER_REPLY_TO || rt.BUYER_REPLY_TO;
  const value = typeof configured === 'string' ? configured.trim() : '';
  if (isSafeReplyTo(value)) return value;
  if (configured) console.error(`BUYER_REPLY_TO is not a usable address; buyer emails reply to ${DEFAULT_BUYER_REPLY_TO}.`);
  return DEFAULT_BUYER_REPLY_TO;
}

type EmailPayload = Parameters<Resend['emails']['send']>[0];

/**
 * Sends a seller email. If Resend rejects (error or throw) a payload that carried reply_to, it is
 * sent once more without reply_to: the buyer's address is the one field we did not write, and a bad
 * one must never cost Doug the alert. Returns true when a send succeeded.
 */
async function sendSellerEmail(resend: Resend, payload: EmailPayload): Promise<boolean> {
  const attempt = async (p: EmailPayload): Promise<unknown> => {
    try {
      const { error } = await resend.emails.send(p);
      return error ?? null;
    } catch (e) {
      return e ?? new Error('send threw');
    }
  };
  const firstError = await attempt(payload);
  if (!firstError) return true;
  if (!payload.reply_to) {
    console.error('Seller notification error:', firstError);
    return false;
  }
  console.error('Seller notification rejected with reply_to; retrying once without it:', firstError);
  const { reply_to: _dropped, ...withoutReplyTo } = payload as EmailPayload & { reply_to?: unknown };
  const retryError = await attempt(withoutReplyTo as EmailPayload);
  if (retryError) {
    console.error('Seller notification error (retry without reply_to):', retryError);
    return false;
  }
  return true;
}

async function sendBuyerConfirmation(
  resend: Resend,
  data: QuoteFormData,
  replyTo: string,
  defaulted: readonly string[] = [],
): Promise<string | null> {
  // The buyer address is the one recipient we did not write. Send only to an address that passes
  // the same simple check as the seller reply_to (no CR/LF, no second address, one @, a dotted
  // domain), and always as a one-element array. The seller email does not depend on this.
  if (!isSafeReplyTo(data.email)) {
    console.warn('API: buyer address failed the safety check; no buyer confirmation sent');
    return null;
  }
  try {
    // Callback leads get their own short confirmation: no quote summary (there is no
    // quote), no delivery promises, no pricing. The full-quote email below is untouched.
    if (data.leadType === 'callback') {
      const { data: emailData, error } = await resend.emails.send({
        from: 'Steel Box Direct <noreply@steelboxdirect.com>',
        to: [data.email],
        reply_to: replyTo,
        subject: 'We got your callback request',
        text: `Hi ${data.name},\n\nWe received your callback request.\n\nWe answer calls 9am to 9pm Eastern, every day. If a call is missed, we follow up by email.\n\nNo action needed from you. If you have questions, reply to this email.\n\n---\nSteel Box Direct`,
      });
      if (error) {
        console.error('Email send error:', error);
        return null;
      }
      return emailData?.id || null;
    }
    // RTO-only additions; non-RTO buyer emails stay byte-for-byte unchanged.
    const rtoSummaryLine = isRentToOwn(data) ? `\n- Payment: ${getPaymentIntentLabel(data)}` : '';
    // A self-pickup RTO lead is not being scheduled a delivery, and this line sits directly
    // under the pick-up all-in paragraph, so the noun has to follow receive_method.
    const rtoHeadsUp = isRentToOwn(data)
      ? `\n\nHeads up: rent-to-own ${data.receive_method === 'pickup' ? 'pick-up' : 'delivery'} is scheduled after your application is approved by My Container Rental, the independent third party that administers the program.`
      : '';
    // The all-in promise is delivery-specific. A self-pickup buyer is not being quoted
    // delivery at all, so promising "delivery to your ZIP" contradicts their own summary line.
    // Multi-container orders (2..4 or 5+) also get a quantity line, and the size line lists every
    // container. A single-container (or legacy-bucket) buyer email is unchanged.
    const isNewMulti = sizeSlotCount(data.quantity) > 1 || data.quantity === '5_plus';
    const quantitySummaryLine = isNewMulti ? `\n- Quantity: ${quantityLabel(data.quantity)}` : '';
    const sizeSummaryText = sizeSummary(containerSizes(data), SIZE_LABELS);
    const allInLine = data.receive_method === 'pickup'
      ? 'Good to know: the price we send you covers the container at the pick-up yard. There is no delivery charge because you are arranging transport yourself, and the seller will confirm the yard location when they reach out.'
      : 'Good to know: the price we send you is all-in. It covers the container plus delivery to your ZIP and placement on flat ground. No surprise freight charges tacked on later.';
    const { data: emailData, error } = await resend.emails.send({
      from: 'Steel Box Direct <noreply@steelboxdirect.com>',
      to: [data.email],
      reply_to: replyTo,
      subject: 'We received your quote request',
      text: `Hi ${data.name},\n\nWe received your request for a shipping container quote.\n\nYour request summary:${quantitySummaryLine}\n- Size: ${isNewMulti ? sizeSummaryText : getOptionLabel(SIZE_LABELS, data.size_preference)}${defaulted.includes('condition_preference') ? '' : `\n- Condition: ${getOptionLabel(CONDITION_LABELS, data.condition_preference)}`}\n- ${data.receive_method === 'pickup' ? 'Self pick-up near' : 'Delivery to'}: ${data.delivery_zip}\n- Timeline: ${getOptionLabel(TIMELINE_LABELS, data.timeline)}${rtoSummaryLine}\n\nWhat happens next:\nA seller will review your request and contact you within 4 business hours with pricing and availability for your area.\n\n${allInLine}${rtoHeadsUp}\n\nNo action needed from you. If you have questions, reply to this email.\n\n---\nSteel Box Direct`,
    });
    if (error) {
      console.error('Email send error:', error);
      return null;
    }
    return emailData?.id || null;
  } catch (err) {
    console.error('Email send exception:', err);
    return null;
  }
}

async function sendSellerNotification(
  resend: Resend,
  data: QuoteFormData,
  leadId: string,
  score: number,
  distance: number | null,
  dbSaved: boolean,
  rtoBulkRequested = false,
  defaulted: readonly string[] = [],
): Promise<boolean> {
  try {
    // Annotated because import.meta.env is typed any here, so without it the string flowing out of
    // this line is any too, and the callback parameter three lines down became an implicit any that
    // failed npx tsc --noEmit. The daily price harvest gates on a clean type check, so a tolerated
    // error would have to be tolerated by a count threshold, and a threshold passes the day one error
    // is fixed and another appears. Type only, no runtime change.
    const sellerEmail: string = import.meta.env.SELLER_EMAIL || process.env.SELLER_EMAIL || 'seller@example.com';
    if (sellerEmail === 'seller@example.com') {
      console.error('🚨 SELLER_EMAIL is not set: seller lead alerts are going to the placeholder seller@example.com and will NOT be received. Set SELLER_EMAIL in the environment.');
    }
    // SELLER_EMAIL can be a comma-separated list to alert multiple recipients.
    const sellerRecipients = sellerEmail.split(',').map((e) => e.trim()).filter(Boolean);
    // Validated upstream, so this always formats; the fallback is belt and braces.
    const phone = formatUsPhone(data.phone) ?? data.phone;

    // Callback leads: email-only pipeline, so this notification IS the record. Phone leads
    // the subject and the first body line so Doug can dial without opening the email.
    // Doug replies straight to the buyer; omitted when the address fails the simple check.
    const sellerReplyTo = isSafeReplyTo(data.email) ? { reply_to: data.email } : {};

    if (data.leadType === 'callback') {
      // ZIP and form source travel only from pages that know them (CallbackForm zip / source props,
      // first /price/). Printed only when they pass a strict shape check, so a hand-built body
      // cannot inject anything; every other callback email is unchanged.
      const cbZip = typeof data.delivery_zip === 'string' && /^[0-9]{5}$/.test(data.delivery_zip) ? data.delivery_zip : '';
      const cbSource = typeof data.lead_source === 'string' && /^[a-z0-9-]{1,40}$/.test(data.lead_source) ? data.lead_source : '';
      const cbPrice = typeof data.price_context === 'string' && /^[\x20-\x7E]{1,200}$/.test(data.price_context) ? data.price_context : '';
      return await sendSellerEmail(resend, {
        from: 'Steel Box Direct <noreply@steelboxdirect.com>',
        to: sellerRecipients,
        ...sellerReplyTo,
        subject: `CALLBACK REQUESTED - ${oneLine(data.name)} - ${oneLine(phone)}${data.size_preference ? ' - ' + oneLine(data.size_preference) : ''}${cbZip ? ' - ZIP ' + cbZip : ''}`,
        text: `${phone} Wants a phone call. Answers 9am-9pm ET daily was promised.\n\nName: ${data.name}\nEmail: ${data.email}${data.size_preference ? `\nSize: ${data.size_preference}` : ''}${cbZip ? `\nZIP: ${cbZip}` : ''}${cbSource ? `\nForm: ${cbSource}` : ''}${cbPrice ? `\nPrice shown: ${cbPrice}` : ''}\n\n${attributionBlock(attributionFields(data))}\n\nNOT in the seller dashboard (callback leads are email-only by design).\nLead ID: ${leadId}\n`,
      });
    }

    const dbWarning = dbSaved
      ? ''
      : '\n⚠️ DATABASE SAVE FAILED: this lead is NOT in the seller dashboard. Capture these details manually and follow up directly.\n';
    // One map feeds both this body and leads.raw_fields.email (sellerEmailFields above).
    const f = sellerEmailFields(data, score, distance, rtoBulkRequested, defaulted);
    const rtoBanner = f.Banner ? `\n🔶 ${f.Banner}\n` : '';

    return await sendSellerEmail(resend, {
      from: 'Steel Box Direct <noreply@steelboxdirect.com>',
      to: sellerRecipients,
      ...sellerReplyTo,
      // Both prefixes are independent and can stack: [ACTION NEEDED] means the DB save failed,
      // [BULK] means the order is multi unit. Doug triages from the subject without opening it.
      subject: sellerSubject(data, score, dbSaved),
      text: `NEW QUOTE REQUEST\n${dbWarning}${rtoBanner}\nLEAD DETAILS\nName: ${f.Name}\nEmail: ${f.Email}\nPhone: ${f.Phone}\n\nDECISIONS\nQuantity: ${f.Quantity}\nSize: ${f.Size}${f['Bulk details'] ? `\nBulk details: ${f['Bulk details']}` : ''}\nCondition: ${f.Condition}\nUse: ${f.Use}\nTimeline: ${f.Timeline}\nPayment intent: ${f['Payment intent']}\n\nDELIVERY\nLocation: ${f.Location}\nService Area: ${f['Service Area']}\nAccess: ${f.Access}\nMethod: ${f.Method}\n\nNOTES\n${f.Notes}\n\n${attributionBlock(f)}\n\nSCORE: ${f.SCORE}\n\nLead ID: ${leadId}${dbSaved ? '' : ' (NOT SAVED to database)'}\n`,
    });
  } catch (err) {
    console.error('Seller notification exception:', err);
    return false;
  }
}

// Abuse controls (F3, 2026-12-11; no paid service).
//
// Rate limit: in memory, per Worker instance, keyed on CF-Connecting-IP (set by Cloudflare's edge,
// which overwrites any client-sent copy). Cloudflare spreads requests over many instances, so this
// is best effort only; the WAF rate-limiting rule on POST /api/submit-quote is the real control.
// Every request counts, including 400s, so a buyer fixing a typo has 5 retries to spare. With no
// CF-Connecting-IP (local dev, tests) there is no key and no limit.
export const RATE_LIMIT_MAX = 6;
export const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
export const RATE_LIMIT_MESSAGE = `Too many requests from this connection. Please call ${PHONE_DISPLAY} or try again in a few minutes.`;
// The limiter itself lives in src/lib/rateLimit.ts (shared with /price/, 2026-12-13); same behavior.
const limiter = createRateLimiter({ max: RATE_LIMIT_MAX, windowMs: RATE_LIMIT_WINDOW_MS, maxKeys: 5000 });

/** Records this request and says whether it is over the limit. Rejected requests are not recorded. */
function overRateLimit(ip: string, now = Date.now()): boolean {
  return limiter.over(ip, now);
}

export function resetRateLimitForTests(): void {
  limiter.reset();
}

// Honeypot: a hidden field ("hp_x7"; CallbackForm's input is cb_hp_x7 and its script sends it as
// hp_x7) on the quote form and every CallbackForm. People never see it; form-filling bots do.
// Anything in it gets a normal-looking success and nothing else. The name, id and label avoid every
// autofill heuristic word (company, website, name, email, address) so a browser never fills it for
// a real buyer, which would silently drop their lead.
const HONEYPOT_FIELD = 'hp_x7';

/** Removes the honeypot from the body (so it never reaches raw_fields) and says whether it was filled. */
function takeHoneypot(body: Record<string, unknown>): boolean {
  const v = body[HONEYPOT_FIELD];
  delete body[HONEYPOT_FIELD];
  if (v === undefined || v === null) return false;
  return (typeof v === 'string' ? v : JSON.stringify(v)).trim() !== '';
}

export const prerender = false;

export const POST: APIRoute = async ({ request, locals }) => {
  console.log('API: POST request received');

  const clientIp = request.headers.get('CF-Connecting-IP');
  if (clientIp && overRateLimit(clientIp)) {
    console.warn('API: rate limited');
    return new Response(JSON.stringify({ error: RATE_LIMIT_MESSAGE }), {
      status: 429,
      headers: { 'Content-Type': 'application/json', 'Retry-After': String(RATE_LIMIT_WINDOW_MS / 1000) },
    });
  }

  let data: QuoteFormData;
  try {
    // Try to get the body. In some environments, it might be safer to clone or read as text first.
    const bodyText = await request.text();
    if (!bodyText) {
      console.error('API: Empty request body');
      return new Response(JSON.stringify({ error: 'Empty request body' }), { status: 400 });
    }
    data = JSON.parse(bodyText);
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      return new Response(JSON.stringify({ error: 'Invalid request body', details: 'expected a JSON object' }), { status: 400 });
    }
    // Stripped from every body, filled or not, before anything reads or stores it.
    if (takeHoneypot(data as unknown as Record<string, unknown>)) {
      console.warn('API: honeypot filled; answered success, nothing saved or sent');
      return new Response(JSON.stringify({ success: true }), { status: 200 });
    }
    // no PII in logs (HS-DATA-001)
    console.log(data.leadType === 'callback' ? 'API: callback lead received' : 'API: Processing lead submission');
  } catch (err: any) {
    console.error('API: Request parsing error:', err.message);
    return new Response(JSON.stringify({ error: 'Invalid request body', details: err.message }), { status: 400 });
  }

  try {
    const isCallback = data.leadType === 'callback';
    const required = isCallback
      ? ['name', 'email', 'phone']
      : ['name', 'email', 'phone', 'size_preference', 'delivery_zip', 'timeline'];
    // Optional since 2026-12-13 (see QUOTE_DEFAULTS): may be absent or blank, but when sent they
    // must still be strings, for the same reason as the required ones below.
    const optionalStrings = isCallback ? [] : Object.keys(QUOTE_DEFAULTS);

    // Every required field stays required, and must be a string: scoring and the emails call
    // string methods on them, so a hand-built body with primary_use: 3 used to pass a truthiness
    // check and then throw, a 500 with no email. Missing or blank is "Missing", wrong type "Invalid".
    for (const field of required) {
      const value = (data as unknown as Record<string, unknown>)[field];
      if (value === undefined || value === null || (typeof value === 'string' && !value.trim())) {
        console.warn(`API: Missing field: ${field}`);
        return new Response(JSON.stringify({ error: `Missing required field: ${field}` }), { status: 400 });
      }
      if (typeof value !== 'string') {
        console.warn(`API: Invalid field type: ${field}`);
        return new Response(JSON.stringify({ error: `Invalid field: ${field}` }), { status: 400 });
      }
    }
    for (const field of optionalStrings) {
      const value = (data as unknown as Record<string, unknown>)[field];
      if (value !== undefined && value !== null && typeof value !== 'string') {
        console.warn(`API: Invalid field type: ${field}`);
        return new Response(JSON.stringify({ error: `Invalid field: ${field}` }), { status: 400 });
      }
    }

    // A phone Doug cannot dial is not a lead (live lead 2026-11-20 had phone "225"). Rejected here,
    // before the insert and before ANY email, for both the quote and the callback path. The
    // phone is still stored and emailed as typed; only the seller email shows it formatted.
    if (!normalizeUsPhone(data.phone)) {
      console.warn('API: Invalid phone number');
      return new Response(JSON.stringify({ error: PHONE_ERROR_MESSAGE }), { status: 400 });
    }

    // The validated body exactly as received, before the rule below rewrites payment_intent;
    // it goes into raw_fields.submission so nothing the buyer sent is ever lost.
    const submitted = { ...data };

    // Fill the fields the form no longer requires (QUOTE_DEFAULTS), AFTER the copy above so the
    // stored submission still shows exactly what the buyer sent.
    let defaulted: string[] = [];
    if (!isCallback) ({ data, defaulted } = applyQuoteDefaults(data));

    // Over-cap rent-to-own requests are recorded as not_sure and flagged, never rejected.
    let rtoBulkRequested = false;
    if (!isCallback) ({ data, rtoBulkRequested } = applyRtoQuantityRule(data));

    // The only fatal dependency: without Resend the lead cannot reach anyone, so say so (500) and
    // let the form show the phone number. Supabase is optional from here on.
    const resend = getResend();
    const supabase = getSupabase();

    // Callback leads carry no ZIP, use, or timeline, so scoring and distance are guarded
    // here: calculateLeadScore/getZipDistance never touch the missing fields.
    const leadScore = isCallback ? 0 : calculateLeadScore(data);
    const distance = isCallback ? null : getZipDistance(data.delivery_zip);
    const inServiceArea = distance === null || distance <= SERVICE_RADIUS_MILES;

    // 1) Try to save to the database, but DO NOT abort if it fails (e.g. Supabase paused/down).
    //    The seller email below is the safety net so a DB outage never silently loses a lead.
    //    Callback leads skip the insert entirely (no schema change; the email IS the record,
    //    the payment-intent precedent), so dbSaved stays false for them.
    //    The id is minted HERE, before the insert, so it exists even when the save fails: the
    //    seller email, the logs and the response all carry it, and an unsaved lead can be
    //    backfilled later under the same id. leads.id keeps its Postgres default; we just
    //    supply the value, so the DB never has to hand a row back.
    const leadId: string = crypto.randomUUID();
    let dbSaved = false;
    if (!isCallback && !supabase) {
      console.error('API: no database client; lead goes to the seller by email only, flagged [ACTION NEEDED].');
    }
    if (!isCallback && supabase) try {
      const coreRow = {
        id: leadId,
        name: data.name,
        email: data.email,
        phone: data.phone,
        size_preference: data.size_preference,
        condition_preference: data.condition_preference,
        primary_use: data.primary_use,
        delivery_zip: data.delivery_zip,
        site_access: data.site_access,
        timeline: data.timeline,
        buyer_notes: data.buyer_notes || null,
        first_touch_source: data.first_touch_source || null,
        first_touch_medium: data.first_touch_medium || null,
        landing_page: data.landing_page || null,
        pages_visited: data.pages_visited || [],
        calculator_result: data.calculator_result || null,
        time_on_site_seconds: data.time_on_site_seconds || null,
        referrer: data.referrer || null,
        lead_score: leadScore,
        in_service_area: inServiceArea,
        distance_miles: distance,
      };
      let extraColumns: Record<string, unknown> = {};
      try {
        extraColumns = leadExtraColumns(submitted, data, leadScore, distance, rtoBulkRequested, defaulted);
      } catch (e: any) {
        console.error('API: could not build the extra lead columns (saving core columns):', e?.message || e);
      }
      // jsonSafe strips NUL bytes, which Postgres rejects in any text column.
      dbSaved = await insertLead(supabase, jsonSafe(coreRow) as Record<string, unknown>, extraColumns);
    } catch (e: any) {
      console.error('API: DB insert threw (continuing to email seller):', e?.message || e);
    }

    // 2) Seller notification ALWAYS fires: the safety net if the DB is down.
    const sellerNotified = await sendSellerNotification(resend, data, leadId, leadScore, distance, dbSaved, rtoBulkRequested, defaulted);

    // 3) Buyer confirmation (best effort); record its id only if we have a DB row to update.
    const emailId = await sendBuyerConfirmation(resend, data, buyerReplyTo(locals), defaulted);
    if (emailId && dbSaved && supabase) {
      try {
        await withDeadline(
          supabase
            .from('leads')
            .update({
              confirmation_email_sent_at: new Date().toISOString(),
              confirmation_email_id: emailId,
            })
            .eq('id', leadId),
          DB_TIMEOUT_MS,
          'confirmation-email-id update',
        );
      } catch (e) {
        console.error('API: confirmation-email-id update failed:', e);
      }
    }

    // Loud, non-silent alerting: a 200 to the buyer must never hide a broken email path.
    // (leadId is a UUID, not PII, so it is safe to log per HS-DATA-001.)
    if (!sellerNotified) {
      console.error(`🚨 SELLER ALERT NOT SENT for lead ${leadId}${dbSaved ? '' : ' (NOT SAVED to database)'}. Resend send failed or SELLER_EMAIL misconfigured. Lead ${dbSaved ? 'IS in the dashboard, follow up there.' : 'is NOT in the dashboard.'}`);
    }
    if (!emailId) {
      console.error(`⚠️ Buyer confirmation send failed for lead ${leadId}${dbSaved ? '' : ' (NOT SAVED to database)'}.`);
    }

    // 4) Success as long as the lead was captured somewhere (DB row OR seller email).
    if (dbSaved || sellerNotified) {
      return new Response(JSON.stringify({
        success: true,
        leadId,
        saved: dbSaved,
        sellerNotified,
        buyerConfirmed: !!emailId,
        score: leadScore,
        priority: getPriorityLabel(leadScore, isCallback ? false : isBulkLead(data)),
      }), { status: 200 });
    }

    // Both the DB write and the seller email failed, so the lead would be lost. Surface an error.
    console.error('API: lead capture FAILED on both DB and seller email; lead not captured');
    return new Response(JSON.stringify({ error: 'We could not submit your request. Please call us or try again shortly.' }), { status: 500 });

  } catch (err) {
    console.error('Handler error:', err);
    return new Response(JSON.stringify({ error: 'Internal server error' }), { status: 500 });
  }
};
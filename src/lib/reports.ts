/**
 * Report builder for /admin/reports: pure functions only, no Supabase, no DOM.
 *
 * The page loads a narrow slice of the leads table (no name, email, phone or notes) plus the
 * lead_id and status of every lead_emails row, then hands both to runReport() with a ReportConfig.
 * Everything here is deterministic given `today` so it can be unit tested
 * (src/lib/reports.test.ts).
 *
 * The group-by fields are the columns the seller notification email shows
 * (src/pages/api/submit-quote.ts, sendSellerNotification) that the leads table actually stores,
 * plus the seller-managed columns (status, lost reason) and a few derived ones (ZIP3, state from
 * the ZIP prefix, priority band, created month/week/weekday). Quantity, payment intent, delivery
 * or pickup, the rent-to-own bulk flag, campaign, the email's priority label and import source are
 * stored since 20261117030000_lead_all_fields.sql; leads saved before that read (blank) for them.
 * raw_fields is never selected: it repeats the buyer's name, email and phone.
 *
 * Dates are bucketed in America/New_York (the business runs on Eastern time), so a lead created
 * at 11pm Eastern on the 31st counts in that month, not the next one.
 *
 * Size groups use size_preference, which is container 1's size. The other sizes of a mixed 2 to 4
 * container order live only in raw_fields.computed.sizes, so they are not grouped here (raw_fields
 * carries PII, see above); the admin lead view shows them.
 */

import { QUANTITY_LABELS, QUANTITY_ORDER } from './quote-quantity';

export const REPORT_TIME_ZONE = 'America/New_York';

/** The lead columns the report page selects. Deliberately no PII. */
export const REPORT_LEAD_COLUMNS = [
  'id',
  'created_at',
  'status',
  'lost_reason',
  'lead_score',
  'size_preference',
  'condition_preference',
  'primary_use',
  'timeline',
  'site_access',
  'delivery_zip',
  'in_service_area',
  'first_touch_source',
  'first_touch_medium',
  'landing_page',
  'referrer',
  'calculator_result',
  'confirmation_email_id',
  'quantity',
  'payment_intent',
  'receive_method',
  'rto_bulk_requested',
  'utm_campaign',
  'priority_label',
  'import_source',
].join(',');

export interface ReportLead {
  id: string;
  created_at: string;
  status: string;
  lost_reason?: string | null;
  lead_score: number | null;
  size_preference?: string | null;
  condition_preference?: string | null;
  primary_use?: string | null;
  timeline?: string | null;
  site_access?: string | null;
  delivery_zip?: string | null;
  in_service_area?: boolean | null;
  first_touch_source?: string | null;
  first_touch_medium?: string | null;
  landing_page?: string | null;
  referrer?: string | null;
  calculator_result?: string | null;
  confirmation_email_id?: string | null;
  quantity?: string | null;
  payment_intent?: string | null;
  receive_method?: string | null;
  rto_bulk_requested?: boolean | null;
  utm_campaign?: string | null;
  priority_label?: string | null;
  import_source?: string | null;
}

export interface ReportEmail {
  lead_id: string;
  status: string; // 'sent' | 'failed' | 'dry_run'
}

/* ------------------------------------------------------------------ fields */

export type FieldKey =
  | 'status'
  | 'lost_reason'
  | 'priority'
  | 'size_preference'
  | 'condition_preference'
  | 'primary_use'
  | 'use_category'
  | 'timeline'
  | 'site_access'
  | 'state'
  | 'zip3'
  | 'delivery_zip'
  | 'in_service_area'
  | 'source'
  | 'first_touch_source'
  | 'first_touch_medium'
  | 'source_medium'
  | 'landing_page'
  | 'referrer_domain'
  | 'calculator_result'
  | 'quantity'
  | 'payment_intent'
  | 'receive_method'
  | 'rto_bulk_requested'
  | 'utm_campaign'
  | 'priority_label'
  | 'import_source'
  | 'buyer_confirmed'
  | 'emailed'
  | 'created_month'
  | 'created_week'
  | 'created_weekday';

export const BLANK = '(blank)';

const STATUS_ORDER = ['new', 'contacted', 'quoted', 'won', 'lost'];
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const VALUE_LABELS: Partial<Record<FieldKey, Record<string, string>>> = {
  status: { new: 'New', contacted: 'Contacted', quoted: 'Quoted', won: 'Won (sale)', lost: 'Lost' },
  lost_reason: {
    price: 'Price', timing: 'Timing', competitor: 'Competitor', unqualified: 'Unqualified',
    no_response: 'No response', spam: 'Spam', scammer: 'Scammer', other: 'Other',
  },
  size_preference: { '20ft': '20ft Standard', '40ft': '40ft Standard', '40ft_hc': '40ft High Cube', not_sure: 'Not sure yet' },
  condition_preference: {
    wind_water_tight: 'Wind and Water Tight (used)', not_sure: 'Not sure yet',
    new: 'New (legacy)', used_good: 'Used good (legacy)', used_budget: 'Used budget (legacy)',
  },
  timeline: { asap: 'As soon as possible', '1_3_months': '1 to 3 months', '3_6_months': '3 to 6 months', researching: 'Just researching' },
  site_access: { easy: 'Easy', challenging: 'Challenging', not_sure: 'Not sure' },
  in_service_area: { yes: 'Yes', no: 'No' },
  // Same wording as the /quote/ form and the seller email (submit-quote.ts).
  // Current and legacy buckets, from the shared module.
  quantity: QUANTITY_LABELS,
  payment_intent: { buy_outright: 'Buy outright', rent_to_own: 'Rent-to-own', not_sure: 'Not sure yet' },
  receive_method: { delivery: 'Tilt-bed delivery', pickup: 'Self pick-up' },
  rto_bulk_requested: { yes: 'Yes', no: 'No' },
  import_source: { live_form: 'Live form', email_import: 'Email import' },
  buyer_confirmed: { yes: 'Yes', no: 'No' },
  emailed: { yes: 'Yes', no: 'No' },
};

/** Preferred value order for enumerated fields; unknown values sort after these, alphabetically. */
const VALUE_ORDER: Partial<Record<FieldKey, string[]>> = {
  status: STATUS_ORDER,
  priority: ['Priority', 'Standard', 'Lower'],
  priority_label: ['BULK - Priority', 'Priority', 'Standard', 'Lower'],
  // Current form values first, then the legacy buckets (leads before 2026-11-19).
  quantity: QUANTITY_ORDER,
  payment_intent: ['buy_outright', 'rent_to_own', 'not_sure'],
  receive_method: ['delivery', 'pickup'],
  rto_bulk_requested: ['yes', 'no'],
  import_source: ['live_form', 'email_import'],
  size_preference: ['20ft', '40ft', '40ft_hc', 'not_sure'],
  timeline: ['asap', '1_3_months', '3_6_months', 'researching'],
  site_access: ['easy', 'challenging', 'not_sure'],
  created_weekday: WEEKDAYS,
  in_service_area: ['yes', 'no'],
  buyer_confirmed: ['yes', 'no'],
  emailed: ['yes', 'no'],
};

export interface FieldDef {
  key: FieldKey;
  label: string;
  hint?: string;
  /** Chronological fields sort by key by default instead of by count. */
  chronological?: boolean;
}

export const FIELDS: FieldDef[] = [
  { key: 'status', label: 'Status' },
  { key: 'lost_reason', label: 'Lost reason' },
  { key: 'priority', label: 'Priority (score band)', hint: 'Priority 50+, Standard 30 to 49, Lower under 30, recomputed from the score for every lead. The bulk override is in Priority label (as shown in email)' },
  { key: 'priority_label', label: 'Priority label (as shown in email)', hint: 'The label the seller email showed, including BULK - Priority. Blank for leads saved before 2026-11-17' },
  { key: 'size_preference', label: 'Container size' },
  { key: 'condition_preference', label: 'Condition' },
  { key: 'primary_use', label: 'Primary use (as typed)' },
  { key: 'use_category', label: 'Use category (as scored)' },
  { key: 'timeline', label: 'Timeline' },
  { key: 'site_access', label: 'Site access' },
  { key: 'state', label: 'State (from ZIP prefix)' },
  { key: 'zip3', label: 'ZIP3 (first 3 digits)' },
  { key: 'delivery_zip', label: 'Delivery ZIP' },
  { key: 'in_service_area', label: 'In service area' },
  { key: 'source', label: 'Source (UTM or referrer)' },
  { key: 'first_touch_source', label: 'First-touch source' },
  { key: 'first_touch_medium', label: 'First-touch medium' },
  { key: 'source_medium', label: 'Source / medium' },
  { key: 'landing_page', label: 'Landing page' },
  { key: 'referrer_domain', label: 'Referrer domain' },
  { key: 'calculator_result', label: 'Calculator result' },
  { key: 'quantity', label: 'Quantity', hint: 'Blank for leads saved before 2026-11-17' },
  { key: 'payment_intent', label: 'Payment intent', hint: 'As the seller email showed it: an over-cap rent-to-own request reads Not sure yet (see Rent-to-own bulk request). Blank for leads saved before 2026-11-17' },
  { key: 'receive_method', label: 'Delivery or pickup', hint: 'Blank for leads saved before 2026-11-17' },
  { key: 'rto_bulk_requested', label: 'Rent-to-own bulk request', hint: 'Asked for rent-to-own above the quantity cap. Blank for leads saved before 2026-11-17 (and imported emails without the banner)' },
  { key: 'utm_campaign', label: 'Campaign (utm_campaign)', hint: 'First-touch utm_campaign. Blank when the visit had none, or the lead predates 2026-11-17' },
  { key: 'import_source', label: 'Import source', hint: 'Live form, or Email import for leads recovered from seller notification emails' },
  { key: 'buyer_confirmed', label: 'Buyer confirmation email sent' },
  { key: 'emailed', label: 'Emailed from dashboard' },
  { key: 'created_month', label: 'Created month', chronological: true },
  { key: 'created_week', label: 'Created week (Mon start)', chronological: true },
  { key: 'created_weekday', label: 'Created weekday', chronological: true },
];

export const FIELD_BY_KEY: Record<FieldKey, FieldDef> = Object.fromEntries(FIELDS.map((f) => [f.key, f])) as Record<FieldKey, FieldDef>;

/* ------------------------------------------------------------------ derived values */

/**
 * Same thresholds as getPriorityLabel() in src/pages/api/submit-quote.ts, without the bulk override
 * (bulk depends on quantity, which is not stored). The parity test in reports.test.ts imports the
 * real function so the two cannot drift.
 */
export function priorityBand(score: number | null | undefined): string {
  const s = score ?? 0;
  if (s >= 50) return 'Priority';
  if (s >= 30) return 'Standard';
  return 'Lower';
}

/** Mirrors the primary_use branch of calculateLeadScore() in submit-quote.ts. */
export function useCategory(primaryUse: string | null | undefined): string {
  const use = (primaryUse || '').toLowerCase();
  if (!use.trim()) return BLANK;
  if (use.includes('farm') || use.includes('equipment') || use.includes('agricultural')) return 'Farm / equipment';
  if (use.includes('storage') || use.includes('workshop')) return 'Storage / workshop';
  return 'Other';
}

export function zip3(zip: string | null | undefined): string {
  const digits = (zip || '').replace(/\D/g, '');
  return digits.length >= 3 ? digits.slice(0, 3) : BLANK;
}

/**
 * State from the first three ZIP digits, using the USPS prefix ranges. Approximate by nature: a
 * handful of prefixes straddle a line, and a ZIP the buyer mistyped maps wherever its prefix does.
 * Ranges are inclusive [from, to, state]; listed exceptions come first.
 */
const ZIP3_RANGES: Array<[number, number, string]> = [
  [55, 55, 'MA'], [733, 733, 'TX'], [885, 885, 'TX'], [569, 569, 'DC'],
  [5, 5, 'NY'], [6, 7, 'PR'], [8, 8, 'VI'], [9, 9, 'PR'],
  [10, 27, 'MA'], [28, 29, 'RI'], [30, 38, 'NH'], [39, 49, 'ME'], [50, 59, 'VT'], [60, 69, 'CT'],
  [70, 89, 'NJ'], [90, 99, 'AE (military)'], [100, 149, 'NY'], [150, 196, 'PA'], [197, 199, 'DE'],
  [200, 200, 'DC'], [201, 201, 'VA'], [202, 205, 'DC'], [206, 219, 'MD'], [220, 246, 'VA'],
  [247, 268, 'WV'], [270, 289, 'NC'], [290, 299, 'SC'], [300, 319, 'GA'], [340, 340, 'AA (military)'],
  [320, 349, 'FL'], [350, 369, 'AL'], [370, 385, 'TN'], [386, 397, 'MS'], [398, 399, 'GA'],
  [400, 427, 'KY'], [430, 459, 'OH'], [460, 479, 'IN'], [480, 499, 'MI'], [500, 528, 'IA'],
  [530, 549, 'WI'], [550, 567, 'MN'], [570, 577, 'SD'], [580, 588, 'ND'], [590, 599, 'MT'],
  [600, 629, 'IL'], [630, 658, 'MO'], [660, 679, 'KS'], [680, 693, 'NE'], [700, 714, 'LA'],
  [716, 729, 'AR'], [730, 749, 'OK'], [750, 799, 'TX'], [800, 816, 'CO'], [820, 831, 'WY'],
  [832, 838, 'ID'], [840, 847, 'UT'], [850, 865, 'AZ'], [870, 884, 'NM'], [889, 898, 'NV'],
  [900, 961, 'CA'], [962, 966, 'AP (military)'], [967, 968, 'HI'], [969, 969, 'GU'],
  [970, 979, 'OR'], [980, 994, 'WA'], [995, 999, 'AK'],
];

export function stateFromZip(zip: string | null | undefined): string {
  const z3 = zip3(zip);
  if (z3 === BLANK) return BLANK;
  const n = Number(z3);
  for (const [from, to, st] of ZIP3_RANGES) if (n >= from && n <= to) return st;
  return 'Unknown';
}

export function referrerDomain(referrer: string | null | undefined): string {
  if (!referrer || !referrer.trim()) return BLANK;
  try {
    return new URL(referrer).hostname.replace(/^www\./, '') || BLANK;
  } catch {
    return referrer.trim();
  }
}

/** Calendar parts of an instant in the report time zone. */
export function zonedDate(iso: string, timeZone = REPORT_TIME_ZONE): { y: number; m: number; d: number } {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(new Date(iso));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  return { y: get('year'), m: get('month'), d: get('day') };
}

const pad = (n: number) => String(n).padStart(2, '0');

/** YYYY-MM-DD of an instant in the report time zone. */
export function zonedDay(iso: string, timeZone = REPORT_TIME_ZONE): string {
  const { y, m, d } = zonedDate(iso, timeZone);
  return `${y}-${pad(m)}-${pad(d)}`;
}

/** Day arithmetic on YYYY-MM-DD strings (calendar days, no time zone involved). */
export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

function weekdayIndex(day: string): number {
  const [y, m, d] = day.split('-').map(Number);
  return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7; // Mon = 0
}

const lower = (v: string | null | undefined) => (v && v.trim() ? v.trim() : BLANK);

export interface LeadContext {
  emailedLeadIds: Set<string>;
}

/** The raw grouping key of a lead for one field. Labels are applied separately by valueLabel(). */
export function fieldValue(lead: ReportLead, key: FieldKey, ctx: LeadContext): string {
  switch (key) {
    case 'status': return lower(lead.status);
    case 'lost_reason': return lower(lead.lost_reason);
    case 'priority': return priorityBand(lead.lead_score);
    case 'size_preference': return lower(lead.size_preference);
    case 'condition_preference': return lower(lead.condition_preference);
    case 'primary_use': return lead.primary_use && lead.primary_use.trim() ? lead.primary_use.trim().toLowerCase() : BLANK;
    case 'use_category': return useCategory(lead.primary_use);
    case 'timeline': return lower(lead.timeline);
    case 'site_access': return lower(lead.site_access);
    case 'state': return stateFromZip(lead.delivery_zip);
    case 'zip3': return zip3(lead.delivery_zip);
    case 'delivery_zip': return lower(lead.delivery_zip);
    case 'in_service_area': return lead.in_service_area === false ? 'no' : 'yes';
    case 'source': {
      if (lead.first_touch_source && lead.first_touch_source.trim()) return lead.first_touch_source.trim().toLowerCase();
      const ref = referrerDomain(lead.referrer);
      return ref === BLANK ? BLANK : ref.toLowerCase();
    }
    case 'first_touch_source': return lower(lead.first_touch_source);
    case 'first_touch_medium': return lower(lead.first_touch_medium);
    case 'source_medium': return `${lower(lead.first_touch_source)} / ${lower(lead.first_touch_medium)}`;
    case 'landing_page': return lower(lead.landing_page);
    case 'referrer_domain': return referrerDomain(lead.referrer);
    case 'calculator_result': return lower(lead.calculator_result);
    case 'quantity': return lower(lead.quantity);
    case 'payment_intent': return lower(lead.payment_intent);
    case 'receive_method': return lower(lead.receive_method);
    case 'rto_bulk_requested': return lead.rto_bulk_requested === true ? 'yes' : lead.rto_bulk_requested === false ? 'no' : BLANK;
    case 'utm_campaign': return lower(lead.utm_campaign);
    case 'priority_label': return lower(lead.priority_label);
    case 'import_source': return lead.import_source && lead.import_source.trim() ? lead.import_source.trim() : 'live_form';
    case 'buyer_confirmed': return lead.confirmation_email_id ? 'yes' : 'no';
    case 'emailed': return ctx.emailedLeadIds.has(lead.id) ? 'yes' : 'no';
    case 'created_month': return zonedDay(lead.created_at).slice(0, 7);
    case 'created_week': {
      const day = zonedDay(lead.created_at);
      return addDays(day, -weekdayIndex(day));
    }
    case 'created_weekday': return WEEKDAYS[weekdayIndex(zonedDay(lead.created_at))];
  }
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function valueLabel(key: FieldKey, value: string): string {
  if (value === BLANK) return BLANK;
  if (key === 'created_month') {
    const [y, m] = value.split('-');
    return `${MONTHS[Number(m) - 1]} ${y}`;
  }
  if (key === 'created_week') return `Week of ${value}`;
  const mapped = VALUE_LABELS[key]?.[value];
  if (mapped) return mapped;
  if (
    key === 'landing_page' || key === 'referrer_domain' || key === 'delivery_zip' || key === 'zip3' || key === 'state' ||
    key === 'utm_campaign' || key === 'priority_label'
  ) return value;
  return value.replace(/_/g, ' ');
}

/** Natural order comparison for two raw values of a field (pipeline order, chronology, then A to Z). */
export function compareValues(key: FieldKey, a: string, b: string): number {
  if (a === b) return 0;
  if (a === BLANK) return 1;
  if (b === BLANK) return -1;
  const order = VALUE_ORDER[key];
  if (order) {
    const ia = order.indexOf(a);
    const ib = order.indexOf(b);
    if (ia !== -1 || ib !== -1) return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
  }
  return a < b ? -1 : 1;
}

/* ------------------------------------------------------------------ config */

export type DatePreset = '7d' | '30d' | '90d' | 'ytd' | 'all' | 'custom';

export interface ReportFilter {
  field: FieldKey;
  op: 'in' | 'not_in';
  values: string[];
}

export type MetricKey = 'leads' | 'pct' | 'avg_score' | 'won' | 'win_rate' | 'lost' | 'emails' | 'emailed_pct';

export interface ReportConfig {
  datePreset: DatePreset;
  from?: string; // YYYY-MM-DD, custom only, inclusive
  to?: string; // YYYY-MM-DD, custom only, inclusive
  groupBy: FieldKey;
  groupBy2?: FieldKey | null;
  filters: ReportFilter[];
  /** The metric the bar and the cross-tab cells show. */
  mainMetric: MetricKey;
  includeDryRun: boolean;
  layout?: 'crosstab' | 'flat';
}

export const METRICS: Array<{ key: MetricKey; label: string; hint: string }> = [
  { key: 'leads', label: 'Leads', hint: 'Leads in the group' },
  { key: 'pct', label: '% of total', hint: 'Share of all leads in this report' },
  { key: 'avg_score', label: 'Avg score', hint: 'Average lead_score' },
  { key: 'won', label: 'Won', hint: 'Status Won (sale)' },
  { key: 'win_rate', label: 'Win rate', hint: 'Won divided by leads in the group' },
  { key: 'lost', label: 'Lost', hint: 'Status Lost' },
  { key: 'emails', label: 'Emails sent', hint: 'Emails sent from the dashboard (failed never count; dry runs only with the toggle)' },
  { key: 'emailed_pct', label: 'Leads emailed %', hint: 'Share of leads with at least one counted email' },
];

export const DEFAULT_CONFIG: ReportConfig = {
  datePreset: 'all',
  groupBy: 'status',
  groupBy2: null,
  filters: [],
  mainMetric: 'leads',
  includeDryRun: false,
  layout: 'crosstab',
};

export const PRESET_REPORTS: Array<{ id: string; name: string; config: ReportConfig }> = [
  { id: 'by-month', name: 'Leads by month', config: { ...DEFAULT_CONFIG, groupBy: 'created_month' } },
  { id: 'by-source', name: 'Leads by source', config: { ...DEFAULT_CONFIG, groupBy: 'source' } },
  { id: 'pipeline', name: 'Pipeline by status', config: { ...DEFAULT_CONFIG, groupBy: 'status' } },
  {
    id: 'lost-reasons', name: 'Lost reasons',
    config: { ...DEFAULT_CONFIG, groupBy: 'lost_reason', filters: [{ field: 'status', op: 'in', values: ['lost'] }] },
  },
  { id: 'size-condition', name: 'Leads by size and condition', config: { ...DEFAULT_CONFIG, groupBy: 'size_preference', groupBy2: 'condition_preference' } },
  { id: 'state-zip3', name: 'Leads by state / ZIP3', config: { ...DEFAULT_CONFIG, groupBy: 'state', groupBy2: 'zip3', layout: 'flat' } },
  { id: 'payment-intent', name: 'Leads by payment intent', config: { ...DEFAULT_CONFIG, groupBy: 'payment_intent' } },
];

/** Inclusive YYYY-MM-DD bounds for a config, given today's date in the report time zone. */
export function dateBounds(config: ReportConfig, today: string): { from: string | null; to: string | null } {
  switch (config.datePreset) {
    case '7d': return { from: addDays(today, -6), to: today };
    case '30d': return { from: addDays(today, -29), to: today };
    case '90d': return { from: addDays(today, -89), to: today };
    case 'ytd': return { from: `${today.slice(0, 4)}-01-01`, to: today };
    case 'all': return { from: null, to: null };
    case 'custom': return { from: config.from || null, to: config.to || null };
  }
}

/** Untrusted JSON (a saved report row) back into a usable config; unknown keys are dropped. */
export function normalizeConfig(raw: unknown): ReportConfig {
  const c = (raw && typeof raw === 'object' ? raw : {}) as Record<string, any>;
  const isField = (k: unknown): k is FieldKey => typeof k === 'string' && k in FIELD_BY_KEY;
  const presets: DatePreset[] = ['7d', '30d', '90d', 'ytd', 'all', 'custom'];
  const metrics = METRICS.map((m) => m.key);
  const isDay = (v: unknown) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
  return {
    datePreset: presets.includes(c.datePreset) ? c.datePreset : 'all',
    from: isDay(c.from) ? c.from : undefined,
    to: isDay(c.to) ? c.to : undefined,
    groupBy: isField(c.groupBy) ? c.groupBy : 'status',
    groupBy2: isField(c.groupBy2) && c.groupBy2 !== c.groupBy ? c.groupBy2 : null,
    filters: Array.isArray(c.filters)
      ? c.filters
          .filter((f: any) => f && isField(f.field) && Array.isArray(f.values))
          .map((f: any) => ({ field: f.field, op: f.op === 'not_in' ? 'not_in' : 'in', values: f.values.map(String) }))
      : [],
    mainMetric: metrics.includes(c.mainMetric) ? c.mainMetric : 'leads',
    includeDryRun: c.includeDryRun === true,
    layout: c.layout === 'flat' ? 'flat' : 'crosstab',
  };
}

/* ------------------------------------------------------------------ aggregation */

export interface Metrics {
  leads: number;
  pct: number; // 0..1
  avg_score: number | null;
  won: number;
  win_rate: number | null; // 0..1
  lost: number;
  emails: number;
  emailed_pct: number | null; // 0..1
}

export interface ReportRow {
  key: string; // raw value(s), joined with \u0001 for two-way groups
  values: string[]; // raw value per group-by
  labels: string[];
  metrics: Metrics;
}

export interface ReportResult {
  rows: ReportRow[];
  totals: Metrics;
  /** Distinct raw values of the second group, in natural order (cross-tab columns). */
  columns: string[];
  /** Two-way groups only: totals per value of group 1 (rows) and group 2 (columns). */
  rowTotals: Map<string, Metrics>;
  colTotals: Map<string, Metrics>;
  /** Leads after the date range and filters. */
  leadCount: number;
  bounds: { from: string | null; to: string | null };
}

interface Acc {
  leads: number;
  scoreSum: number;
  scoreN: number;
  won: number;
  lost: number;
  emails: number;
  emailedLeads: number;
}

/** A cross-tab cell with no leads: counts are zero, rates are undefined. */
export const EMPTY_METRICS: Metrics = { leads: 0, pct: 0, avg_score: null, won: 0, win_rate: null, lost: 0, emails: 0, emailed_pct: null };

const newAcc = (): Acc => ({ leads: 0, scoreSum: 0, scoreN: 0, won: 0, lost: 0, emails: 0, emailedLeads: 0 });

function finish(a: Acc, grandTotal: number): Metrics {
  return {
    leads: a.leads,
    pct: grandTotal ? a.leads / grandTotal : 0,
    avg_score: a.scoreN ? a.scoreSum / a.scoreN : null,
    won: a.won,
    win_rate: a.leads ? a.won / a.leads : null,
    lost: a.lost,
    emails: a.emails,
    emailed_pct: a.leads ? a.emailedLeads / a.leads : null,
  };
}

/** Counted emails per lead: 'sent' always, 'dry_run' only when included, 'failed' never. */
export function emailCounts(emails: ReportEmail[], includeDryRun: boolean): Map<string, number> {
  const counts = new Map<string, number>();
  for (const e of emails) {
    if (e.status === 'sent' || (includeDryRun && e.status === 'dry_run')) {
      counts.set(e.lead_id, (counts.get(e.lead_id) || 0) + 1);
    }
  }
  return counts;
}

/** Leads inside the date range and passing every filter. */
export function filterLeads(
  leads: ReportLead[],
  config: ReportConfig,
  today: string,
  ctx: LeadContext,
): ReportLead[] {
  const { from, to } = dateBounds(config, today);
  return leads.filter((lead) => {
    if (from || to) {
      const day = zonedDay(lead.created_at);
      if (from && day < from) return false;
      if (to && day > to) return false;
    }
    for (const f of config.filters) {
      if (!f.values.length) continue;
      const hit = f.values.includes(fieldValue(lead, f.field, ctx));
      if (f.op === 'in' ? !hit : hit) return false;
    }
    return true;
  });
}

export const KEY_SEP = '\u0001';

export function runReport(
  leads: ReportLead[],
  emails: ReportEmail[],
  config: ReportConfig,
  today: string,
): ReportResult {
  const counts = emailCounts(emails, config.includeDryRun);
  const ctx: LeadContext = { emailedLeadIds: new Set(counts.keys()) };
  const kept = filterLeads(leads, config, today, ctx);
  const groups: FieldKey[] = config.groupBy2 && config.groupBy2 !== config.groupBy
    ? [config.groupBy, config.groupBy2]
    : [config.groupBy];

  const accs = new Map<string, { values: string[]; acc: Acc }>();
  const total = newAcc();
  const columns = new Set<string>();
  const rowAccs = new Map<string, Acc>();
  const colAccs = new Map<string, Acc>();
  const accFor = (m: Map<string, Acc>, k: string) => {
    let a = m.get(k);
    if (!a) m.set(k, (a = newAcc()));
    return a;
  };

  for (const lead of kept) {
    const values = groups.map((g) => fieldValue(lead, g, ctx));
    if (groups[1]) columns.add(values[1]);
    const key = values.join(KEY_SEP);
    let entry = accs.get(key);
    if (!entry) accs.set(key, (entry = { values, acc: newAcc() }));
    const targets = [entry.acc, total];
    if (groups[1]) targets.push(accFor(rowAccs, values[0]), accFor(colAccs, values[1]));
    for (const a of targets) {
      a.leads += 1;
      if (typeof lead.lead_score === 'number') {
        a.scoreSum += lead.lead_score;
        a.scoreN += 1;
      }
      if (lead.status === 'won') a.won += 1;
      if (lead.status === 'lost') a.lost += 1;
      const n = counts.get(lead.id) || 0;
      a.emails += n;
      if (n > 0) a.emailedLeads += 1;
    }
  }

  const rows: ReportRow[] = [...accs.entries()].map(([key, { values, acc }]) => ({
    key,
    values,
    labels: values.map((v, i) => valueLabel(groups[i], v)),
    metrics: finish(acc, total.leads),
  }));
  rows.sort((a, b) => defaultRowOrder(groups, a, b));

  return {
    rows,
    totals: finish(total, total.leads),
    columns: groups[1] ? [...columns].sort((a, b) => compareValues(groups[1], a, b)) : [],
    rowTotals: new Map([...rowAccs].map(([k, a]) => [k, finish(a, total.leads)])),
    colTotals: new Map([...colAccs].map(([k, a]) => [k, finish(a, total.leads)])),
    leadCount: kept.length,
    bounds: dateBounds(config, today),
  };
}

/** Groups whose values have a natural order (pipeline, priority, quantity buckets) read in that order. */
const ORDERED_FIELDS_FIRST: FieldKey[] = ['status', 'priority', 'priority_label', 'quantity'];
const ORDERED_FIRST = new Set<FieldKey>(ORDERED_FIELDS_FIRST);

/** Chronological groups read oldest first; everything else biggest first, ties in natural order. */
function defaultRowOrder(groups: FieldKey[], a: ReportRow, b: ReportRow): number {
  const first = FIELD_BY_KEY[groups[0]];
  if (first.chronological || ORDERED_FIRST.has(groups[0])) {
    for (let i = 0; i < groups.length; i++) {
      const c = compareValues(groups[i], a.values[i], b.values[i]);
      if (c) return c;
    }
    return 0;
  }
  if (b.metrics.leads !== a.metrics.leads) return b.metrics.leads - a.metrics.leads;
  for (let i = 0; i < groups.length; i++) {
    const c = compareValues(groups[i], a.values[i], b.values[i]);
    if (c) return c;
  }
  return 0;
}

export type SortKey = { col: 'group'; index: number } | { col: 'metric'; metric: MetricKey };

/** Header-click sorting. Nulls (no data) always sink to the bottom. */
export function sortRows(rows: ReportRow[], groups: FieldKey[], sort: SortKey, dir: 'asc' | 'desc'): ReportRow[] {
  const sign = dir === 'asc' ? 1 : -1;
  return [...rows].sort((a, b) => {
    if (sort.col === 'group') {
      return sign * compareValues(groups[sort.index], a.values[sort.index], b.values[sort.index]);
    }
    const x = a.metrics[sort.metric];
    const y = b.metrics[sort.metric];
    if (x === null && y === null) return 0;
    if (x === null) return 1;
    if (y === null) return -1;
    return sign * (x - y);
  });
}

/* ------------------------------------------------------------------ formatting and CSV */

export function formatMetric(metric: MetricKey, value: number | null): string {
  if (value === null) return '';
  switch (metric) {
    case 'pct':
    case 'win_rate':
    case 'emailed_pct':
      return `${(value * 100).toFixed(1)}%`;
    case 'avg_score':
      return value.toFixed(1);
    default:
      return String(value);
  }
}

function csvCell(v: string): string {
  // Leading = + - @ would be read as a formula by a spreadsheet; landing pages and typed uses are
  // buyer-controlled text, so neutralise them.
  const safe = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function toCsv(header: string[], body: string[][]): string {
  return [header, ...body].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

/** Flat CSV: one row per group (or group pair), every metric, then a totals row. */
export function reportCsv(result: ReportResult, groups: FieldKey[], rows = result.rows): string {
  const header = [...groups.map((g) => FIELD_BY_KEY[g].label), ...METRICS.map((m) => m.label)];
  const line = (labels: string[], m: Metrics) => [...labels, ...METRICS.map((x) => formatMetric(x.key, m[x.key]))];
  const body = rows.map((r) => line(r.labels, r.metrics));
  body.push(line(groups.map((_, i) => (i === 0 ? 'Total' : '')), result.totals));
  return toCsv(header, body);
}

/** Cross-tab CSV: group 1 down, group 2 across, one metric in the cells, totals row and column. */
export function crossTabCsv(result: ReportResult, groups: FieldKey[], metric: MetricKey, rowValues: string[]): string {
  const [g1, g2] = groups;
  const header = [`${FIELD_BY_KEY[g1].label} \\ ${FIELD_BY_KEY[g2].label}`, ...result.columns.map((c) => valueLabel(g2, c)), 'Total'];
  const cells = new Map(result.rows.map((r) => [r.key, r.metrics]));
  const body = rowValues.map((rv) => [
    valueLabel(g1, rv),
    ...result.columns.map((cv) => formatMetric(metric, (cells.get(rv + KEY_SEP + cv) ?? EMPTY_METRICS)[metric])),
    formatMetric(metric, result.rowTotals.get(rv)?.[metric] ?? null),
  ]);
  body.push([
    'Total',
    ...result.columns.map((cv) => formatMetric(metric, result.colTotals.get(cv)?.[metric] ?? null)),
    formatMetric(metric, result.totals[metric]),
  ]);
  return toCsv(header, body);
}

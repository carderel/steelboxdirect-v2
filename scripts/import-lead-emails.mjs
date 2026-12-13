#!/usr/bin/env node
/**
 * LOCAL ONLY: import historical seller lead-notification emails (.eml) into the leads table.
 *
 * The seller email built by src/pages/api/submit-quote.ts (sendSellerNotification) is the record of
 * every lead whose database save failed ("[ACTION NEEDED]" subject). This script parses those
 * emails back into leads rows so the dashboard and /admin/reports see them.
 *
 * Env (both required; .env files are never read, so a cloud key cannot be picked up by accident):
 *   SUPABASE_URL               MUST be http://127.0.0.1:<port> or http://localhost:<port>
 *   SUPABASE_SERVICE_ROLE_KEY  the LOCAL secret key from `npx -y supabase@3.2.0 status -o env`
 *
 * Usage:
 *   SUPABASE_URL=http://127.0.0.1:55421 SUPABASE_SERVICE_ROLE_KEY=<local secret> \
 *     node scripts/import-lead-emails.mjs <folder> [--dry-run] [--ids-out <file>]
 *
 *   --dry-run        parse, classify, dedupe and check the DB, print counts and a redacted table,
 *                    write nothing
 *   --ids-out <file> write the ids of the rows inserted by this run, one per line
 *
 * Output is redacted: no name, email, phone, street, notes or file name (file names can contain a
 * customer's name). Files are referred to by their index in sorted order.
 *
 * What is written per lead:
 *   - the original lead columns, mapped from the email (created_at = the email Date header);
 *   - quantity, payment_intent, receive_method, rto_bulk_requested, priority_label (migration
 *     20261117030000), stored as the /quote/ form's codes;
 *   - raw_fields: every parsed field, label -> value exactly as shown, so nothing is lost;
 *   - import_source = 'email_import', import_ref = the email's Message-ID;
 *   - id = the Lead ID printed in the email when there is one (submit-quote mints it before the
 *     insert precisely so a failed save can be backfilled under the same id); otherwise a
 *     deterministic UUID derived from the Message-ID, so a rerun maps to the same id.
 *   - status 'new' (nothing in a seller notification says otherwise).
 *
 * Skipped (counted by reason): buyer confirmations, callback requests (email-only by design),
 * replies, unrelated mail, unparseable notifications, and internal test leads (a "test" marker in
 * the name or email, or a lead email equal to one of the notification's own recipients).
 * Dedupe: same email + same Eastern calendar day + same size = one lead; the earliest is kept.
 * Idempotent: a lead whose id or Message-ID is already in the database, or an identical row
 * (same email, created_at and size), is not inserted again.
 *
 * Inserts only. The immutability trigger is BEFORE UPDATE, so a historical created_at is allowed.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';

// ---------------------------------------------------------------------------------------------
// MIME
// ---------------------------------------------------------------------------------------------

function splitHeaderBody(raw) {
  const m = raw.match(/\r?\n\r?\n/);
  if (!m) return { headerText: raw, body: '' };
  return { headerText: raw.slice(0, m.index), body: raw.slice(m.index + m[0].length) };
}

/** Parse RFC 5322 headers, unfolding continuation lines. Keys are lower case; first value wins. */
export function parseHeaders(headerText) {
  const unfolded = headerText.replace(/\r?\n[ \t]+/g, ' ');
  const headers = {};
  for (const line of unfolded.split(/\r?\n/)) {
    const i = line.indexOf(':');
    if (i <= 0) continue;
    const key = line.slice(0, i).trim().toLowerCase();
    if (!(key in headers)) headers[key] = line.slice(i + 1).trim();
  }
  return headers;
}

function charsetToEncoding(charset) {
  const c = (charset || 'utf-8').toLowerCase().replace(/^"|"$/g, '');
  if (c === 'utf-8' || c === 'utf8' || c === 'us-ascii') return 'utf8';
  if (c === 'iso-8859-1' || c === 'latin1' || c === 'windows-1252') return 'latin1';
  return 'utf8';
}

export function decodeQuotedPrintable(text, charset = 'utf-8') {
  const soft = text.replace(/=\r?\n/g, '');
  const bytes = [];
  for (let i = 0; i < soft.length; i++) {
    const ch = soft[i];
    if (ch === '=' && /^[0-9A-Fa-f]{2}$/.test(soft.slice(i + 1, i + 3))) {
      bytes.push(parseInt(soft.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      // Raw (already 8-bit) characters are re-encoded as UTF-8 bytes.
      for (const b of Buffer.from(ch, 'utf8')) bytes.push(b);
    }
  }
  return Buffer.from(bytes).toString(charsetToEncoding(charset));
}

/** Decode RFC 2047 encoded words (=?utf-8?Q?...?= / =?utf-8?B?...?=) in a header value. */
export function decodeEncodedWords(value) {
  if (!value) return value;
  return value
    .replace(/(=\?[^?]+\?[QqBb]\?[^?]*\?=)\s+(?==\?)/g, '$1')
    .replace(/=\?([^?]+)\?([QqBb])\?([^?]*)\?=/g, (_, charset, enc, data) => {
      if (enc.toUpperCase() === 'B') return Buffer.from(data, 'base64').toString(charsetToEncoding(charset));
      return decodeQuotedPrintable(data.replace(/_/g, ' '), charset);
    });
}

function paramOf(headerValue, name) {
  const m = (headerValue || '').match(new RegExp(`${name}\\s*=\\s*("([^"]*)"|[^;\\s]+)`, 'i'));
  return m ? (m[2] ?? m[1]) : undefined;
}

function decodeBody(body, headers) {
  const cte = (headers['content-transfer-encoding'] || '7bit').toLowerCase();
  const charset = paramOf(headers['content-type'], 'charset') || 'utf-8';
  if (cte === 'quoted-printable') return decodeQuotedPrintable(body, charset);
  if (cte === 'base64') return Buffer.from(body.replace(/\s+/g, ''), 'base64').toString(charsetToEncoding(charset));
  return body;
}

export function htmlToText(html) {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|li|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&amp;/g, '&');
}

/** Collect {type, text} leaf parts, walking multipart bodies recursively. */
function collectParts(headers, body, out) {
  const ctype = (headers['content-type'] || 'text/plain').toLowerCase();
  if (ctype.startsWith('multipart/')) {
    const boundary = paramOf(headers['content-type'], 'boundary');
    if (!boundary) return;
    const pieces = body.split(new RegExp(`\\r?\\n?--${boundary.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:--)?[ \\t]*\\r?\\n?`));
    for (const piece of pieces) {
      if (!piece.trim()) continue;
      const { headerText, body: partBody } = splitHeaderBody(piece);
      collectParts(parseHeaders(headerText), partBody, out);
    }
    return;
  }
  if (ctype.startsWith('message/rfc822')) {
    const inner = parseEml(body);
    out.push({ type: 'text/plain', text: inner.text, innerHeaders: inner.headers });
    return;
  }
  if (ctype.startsWith('text/plain') || ctype.startsWith('text/html')) {
    out.push({ type: ctype.startsWith('text/html') ? 'text/html' : 'text/plain', text: decodeBody(body, headers) });
  }
}

/** Parse an .eml string into decoded headers and a plain-text body (HTML-only bodies are converted). */
export function parseEml(raw) {
  const { headerText, body } = splitHeaderBody(raw);
  const headers = parseHeaders(headerText);
  for (const k of ['subject', 'from', 'to']) if (headers[k]) headers[k] = decodeEncodedWords(headers[k]);
  const parts = [];
  collectParts(headers, body, parts);
  const plain = parts.find((p) => p.type === 'text/plain');
  const html = parts.find((p) => p.type === 'text/html');
  const text = plain ? plain.text : html ? htmlToText(html.text) : '';
  return { headers, text: text.replace(/\r\n/g, '\n') };
}

// ---------------------------------------------------------------------------------------------
// Seller-notification template (submit-quote.ts sendSellerNotification, all versions since 2026-05)
// ---------------------------------------------------------------------------------------------

const SECTION_HEADINGS = new Set(['NEW QUOTE REQUEST', 'LEAD DETAILS', 'DECISIONS', 'DELIVERY', 'NOTES', 'ATTRIBUTION']);

/**
 * Parse the body of a seller notification into label -> value pairs exactly as shown.
 * NOTES is free text spanning lines up to the ATTRIBUTION heading, so it is captured as one block
 * and never mined for "Label: value" lines. Banner lines (DB warning, RTO) go into `banners`.
 */
export function parseNotificationBody(text) {
  const lines = text.replace(/^>\s?/gm, '').split('\n');
  const fields = {};
  const banners = [];
  let section = '';
  let notes = null;
  // NOTES ends at the LAST "ATTRIBUTION" heading, so a buyer typing that word alone cannot cut it short.
  let attributionAt = -1;
  for (let i = lines.length - 1; i >= 0; i--) if (lines[i].trim() === 'ATTRIBUTION') { attributionAt = i; break; }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const t = line.trim();
    if (section === 'NOTES' && i !== attributionAt) {
      notes = notes === null ? line : `${notes}\n${line}`;
      continue;
    }
    if (SECTION_HEADINGS.has(t)) {
      section = t;
      if (t === 'NOTES') notes = null;
      continue;
    }
    if (!t) continue;
    const score = t.match(/^SCORE:\s*(-?\d+)\s*-\s*(.+)$/);
    if (score) {
      fields.SCORE = `${score[1]} - ${score[2]}`;
      continue;
    }
    const kv = line.match(/^([A-Z][A-Za-z ]*?):\s?(.*)$/);
    if (kv && section !== 'NEW QUOTE REQUEST') {
      if (!(kv[1] in fields)) fields[kv[1]] = kv[2].trim();
      continue;
    }
    if (section === 'NEW QUOTE REQUEST' || section === '') banners.push(t);
  }
  if (notes !== null) fields.Notes = notes.trim();
  return { fields, banners };
}

// Inverse of the label maps in submit-quote.ts / the /quote/ form option labels.
// Current form labels (2026-11-19) and the legacy buckets; see src/lib/quote-quantity.ts.
const QUANTITY_CODES = {
  '1 container': '1', '2 containers': '2', '3 containers': '3', '4 containers': '4', '5 or more': '5_plus',
  '2 to 4': '2_4', '5 to 9': '5_9', '10 to 19': '10_19', '20 or more': '20_plus',
};

/**
 * Container 1's size from the email's Size line. Since 2026-11-19 a mixed order reads
 * "20ft x2, 40ft"; the column holds the first size and the whole line stays in raw_fields.Size.
 */
export function firstSizeOf(sizeLine) {
  if (sizeLine === undefined || sizeLine === null) return sizeLine;
  return String(sizeLine).split(',')[0].replace(/\s+x\d+\s*$/, '').trim();
}
const PAYMENT_CODES = {
  'Buy outright': 'buy_outright',
  'Rent-to-own, 12-48 months (subject to third-party approval)': 'rent_to_own',
  'Not sure yet': 'not_sure',
};
const METHOD_CODES = { 'Tilt-bed delivery': 'delivery', 'Self pick-up': 'pickup' };

// CHECK-constrained columns. Raw codes are what the email shows; buyer-facing labels are accepted
// too in case an email ever carried them. The columns are NOT NULL, so a value that fits nowhere
// falls back to the column's "unknown" value and is reported as a misfit (raw value kept in raw_fields).
const ENUMS = {
  size_preference: {
    allowed: ['20ft', '40ft', '40ft_hc', 'not_sure'],
    labels: { '20ft Standard': '20ft', '40ft Standard': '40ft', '40ft High Cube': '40ft_hc', 'Not sure yet': 'not_sure' },
    fallback: 'not_sure',
  },
  condition_preference: {
    allowed: ['wind_water_tight', 'not_sure', 'new', 'used_good', 'used_budget'],
    // "(not answered)": since 2026-12-13 the seller email flags a condition the server defaulted
    // (QUOTE_DEFAULTS in src/pages/api/submit-quote.ts); the stored value is the one before it.
    labels: {
      'Wind and Water Tight (used)': 'wind_water_tight',
      'Not sure yet': 'not_sure',
      'wind_water_tight (not answered)': 'wind_water_tight',
    },
    fallback: 'not_sure',
  },
  // "Not answered": a site access the buyer skipped, which the live API stores as not_sure.
  site_access: { allowed: ['easy', 'challenging', 'not_sure'], labels: { 'Not answered': 'not_sure' }, fallback: 'not_sure' },
  timeline: {
    allowed: ['asap', '1_3_months', '3_6_months', 'researching'],
    labels: { 'As soon as possible': 'asap', '1 to 3 months': '1_3_months', '3 to 6 months': '3_6_months', 'Just researching': 'researching' },
    // No "unknown" member exists; "researching" is the least committal one. Always reported.
    fallback: 'researching',
  },
};

function mapEnum(column, value, misfits) {
  const spec = ENUMS[column];
  const v = (value || '').trim();
  if (spec.allowed.includes(v)) return v;
  if (spec.labels[v]) return spec.labels[v];
  misfits.push({ column, value: v || '(missing)', storedAs: spec.fallback });
  return spec.fallback;
}

function orNull(v, ...unknowns) {
  if (v === undefined || v === null) return null;
  const t = String(v).trim();
  if (!t || unknowns.includes(t)) return null;
  return t;
}

const UUID_RE = /\b([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\b/i;

/** Deterministic RFC 4122-shaped UUID (v5 layout, SHA-1) from a string, so reruns map to the same id. */
export function deterministicUuid(seed) {
  const h = crypto.createHash('sha1').update(`sbd-lead-email-import:${seed}`).digest();
  h[6] = (h[6] & 0x0f) | 0x50;
  h[8] = (h[8] & 0x3f) | 0x80;
  const x = h.subarray(0, 16).toString('hex');
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
}

/**
 * Classify a parsed email. Returns {kind, reason?}. kind 'lead' means a seller notification
 * (possibly forwarded); anything else is skipped with `reason`.
 */
export function classify(parsed) {
  const subject = (parsed.headers.subject || '').trim();
  const text = parsed.text || '';
  const isReply = /^(re|aw)\s*:/i.test(subject);
  const isForward = /^(fwd?|fw)\s*:/i.test(subject);
  const looksLikeNotification = /^\s*(>\s*)?NEW QUOTE REQUEST\s*$/m.test(text) && /^\s*(>\s*)?LEAD DETAILS\s*$/m.test(text);
  if (/CALLBACK REQUESTED/i.test(subject)) return { kind: 'skip', reason: 'callback request (email-only by design)' };
  if (/we received your quote request|we got your callback request/i.test(subject)) return { kind: 'skip', reason: 'buyer confirmation' };
  if (isReply) return { kind: 'skip', reason: 'reply' };
  if (/New Quote Request -/i.test(subject) && looksLikeNotification) return { kind: 'lead', forwarded: isForward };
  if (isForward && looksLikeNotification) return { kind: 'lead', forwarded: true };
  if (/New Quote Request -/i.test(subject)) return { kind: 'skip', reason: 'unparseable notification' };
  return { kind: 'skip', reason: 'unrelated' };
}

function recipientsOf(headers) {
  return (headers.to || '')
    .split(',')
    .map((s) => (s.match(/<([^>]+)>/)?.[1] || s).trim().toLowerCase())
    .filter(Boolean);
}

/** True for internal tests: a "test" marker in name or email, or the lead's email is a recipient. */
export function isInternalTest(lead, headers) {
  if (/\btest\b/i.test(lead.name)) return true;
  const [local = '', domain = ''] = lead.email.toLowerCase().split('@');
  if (/\btest\b/.test(local) || /^test\./.test(domain)) return true;
  return recipientsOf(headers).includes(lead.email.toLowerCase());
}

/** For a forwarded notification, the original send time from the quoted header block, if present. */
function forwardedDate(text) {
  const m = text.match(/^(?:>\s*)?Date:\s*(.+)$/m);
  if (!m) return null;
  const d = new Date(m[1].replace(/\s+at\s+/i, ' '));
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * Map a parsed seller notification to a leads row plus report-only metadata.
 * Returns {row, misfits, meta} or {error} when a NOT NULL contact field is missing.
 */
export function mapToLead(parsed, { forwarded = false } = {}) {
  const { headers, text } = parsed;
  // A forward's own Date is the forward time; the lead time is in the quoted header block.
  const bodyText = forwarded ? text.slice(Math.max(0, text.search(/^\s*(>\s*)?NEW QUOTE REQUEST\s*$/m))) : text;
  const { fields, banners } = parseNotificationBody(bodyText);
  const misfits = [];

  const name = orNull(fields.Name);
  const email = orNull(fields.Email);
  const phone = orNull(fields.Phone);
  if (!name || !email || !phone) return { error: 'unparseable notification (missing name, email or phone)' };

  const date = (forwarded && forwardedDate(text)) || new Date(headers.date);
  if (Number.isNaN(date.getTime())) return { error: 'unparseable notification (no usable Date)' };

  const location = fields.Location || '';
  const zip = (location.match(/^\s*([^\s(]+)/) || [])[1] || '';
  const distance = location.match(/\((\d+)\s*mi from/);

  const [srcRaw = '', medRaw = ''] = (fields.Source || '').split(' / ');
  const pages = orNull(fields['Pages Visited'], 'Unknown');
  const scoreM = (fields.SCORE || '').match(/^(-?\d+)\s*-\s*(.+)$/);
  const serviceArea = (fields['Service Area'] || '').trim();

  const leadIdM = (fields['Lead ID'] || '').match(UUID_RE);
  const messageId = (headers['message-id'] || '').replace(/^<|>$/g, '') || null;
  const id = leadIdM
    ? leadIdM[1].toLowerCase()
    : deterministicUuid(messageId || crypto.createHash('sha256').update(text).digest('hex'));

  const quantityRaw = fields.Quantity;
  const paymentRaw = fields['Payment intent'];
  const methodRaw = fields.Method;
  const rtoBulk = banners.some((b) => /Asked for rent-to-own on a/i.test(b));

  const notes = orNull(fields.Notes, 'None provided');

  const row = {
    id,
    created_at: date.toISOString(),
    name,
    email,
    phone,
    size_preference: mapEnum('size_preference', firstSizeOf(fields.Size), misfits),
    condition_preference: mapEnum('condition_preference', fields.Condition, misfits),
    // "Not answered" (and the older "Not provided") is the email's word for a skipped use, which
    // the live API stores blank.
    primary_use: ['Not answered', 'Not provided'].includes((fields.Use || '').trim()) ? '' : (fields.Use || '').trim(),
    delivery_zip: zip,
    site_access: mapEnum('site_access', fields.Access, misfits),
    timeline: mapEnum('timeline', fields.Timeline, misfits),
    buyer_notes: notes,
    first_touch_source: orNull(srcRaw, 'Unknown'),
    first_touch_medium: orNull(medRaw, 'Unknown'),
    landing_page: orNull(fields['Landing Page'], 'Unknown'),
    pages_visited: pages ? pages.split(/,\s*/).filter(Boolean) : [],
    calculator_result: orNull(fields['Calculator Result'], 'Not used'),
    // The email shows minutes rounded (Math.round(s / 60)), so seconds cannot be recovered
    // exactly; the column stays null and the shown value is kept in raw_fields["Time on Site"].
    time_on_site_seconds: null,
    // "Referrer:" and "Campaign:" lines exist only in emails sent after 2026-11-17; older ones leave null.
    referrer: orNull(fields.Referrer),
    lead_score: scoreM ? Number(scoreM[1]) : 0,
    in_service_area: /^OUTSIDE/i.test(serviceArea) ? false : true,
    distance_miles: distance ? Number(distance[1]) : null,
    status: 'new',
    quantity: quantityRaw === undefined ? null : QUANTITY_CODES[quantityRaw] || orNull(quantityRaw),
    payment_intent: paymentRaw === undefined ? null : PAYMENT_CODES[paymentRaw] || orNull(paymentRaw),
    receive_method: methodRaw === undefined ? null : METHOD_CODES[methodRaw] || orNull(methodRaw),
    rto_bulk_requested: rtoBulk ? true : null,
    utm_campaign: orNull(fields.Campaign, 'None'),
    priority_label: scoreM ? scoreM[2].trim() : null,
    raw_fields: { ...fields, ...(banners.length ? { Banners: banners } : {}), Subject: headers.subject || '' },
    import_source: 'email_import',
    import_ref: messageId,
  };
  if (!fields.Size) misfits.push({ column: 'size_preference', value: '(missing)', storedAs: row.size_preference });
  if (!scoreM) misfits.push({ column: 'lead_score', value: fields.SCORE || '(missing)', storedAs: 0 });

  const meta = {
    forwarded,
    leadIdInEmail: !!leadIdM,
    templateFields: Object.keys(fields),
  };
  return { row, misfits, meta };
}

/** Calendar day in America/New_York (the business's day, and the one /admin/reports uses). */
export function easternDay(iso) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
}

/** Same email + same Eastern day + same size = one lead; keep the earliest. */
export function dedupe(leads) {
  const sorted = [...leads].sort((a, b) => a.row.created_at.localeCompare(b.row.created_at));
  const seen = new Map();
  const kept = [];
  const dupes = [];
  for (const l of sorted) {
    const key = `${l.row.email.trim().toLowerCase()}|${easternDay(l.row.created_at)}|${l.row.size_preference}`;
    if (seen.has(key)) dupes.push({ ...l, duplicateOf: seen.get(key) });
    else {
      seen.set(key, l);
      kept.push(l);
    }
  }
  return { kept, dupes };
}

// ---------------------------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------------------------

function parseArgs(argv) {
  const args = { dir: null, dryRun: false, idsOut: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--dry-run') args.dryRun = true;
    else if (a === '--ids-out') args.idsOut = argv[++i];
    else if (a.startsWith('--')) throw new Error(`Unknown option ${a}`);
    else args.dir = a;
  }
  if (!args.dir) throw new Error('Usage: node scripts/import-lead-emails.mjs <folder> [--dry-run] [--ids-out <file>]');
  return args;
}

export function assertLocalUrl(url) {
  let host;
  try {
    host = new URL(url).hostname;
  } catch {
    throw new Error(`SUPABASE_URL is not a URL: ${url}`);
  }
  if (!['127.0.0.1', 'localhost', '::1', '[::1]'].includes(host)) {
    throw new Error(`REFUSING: SUPABASE_URL host is "${host}". This script only runs against a local Supabase stack (127.0.0.1 / localhost).`);
  }
}

function tally(map, key) {
  map[key] = (map[key] || 0) + 1;
}

function printTable(rows) {
  const cols = Object.keys(rows[0] || {});
  const width = cols.map((c) => Math.max(c.length, ...rows.map((r) => String(r[c]).length)));
  const fmt = (r) => cols.map((c, i) => String(r[c]).padEnd(width[i])).join('  ');
  console.log(fmt(Object.fromEntries(cols.map((c) => [c, c]))));
  for (const r of rows) console.log(fmt(r));
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Missing env: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are both required.');
  assertLocalUrl(url);

  const files = fs.readdirSync(args.dir).filter((f) => f.toLowerCase().endsWith('.eml')).sort();
  const skipped = {};
  const candidates = [];
  files.forEach((f, index) => {
    const parsed = parseEml(fs.readFileSync(path.join(args.dir, f), 'utf8'));
    const c = classify(parsed);
    if (c.kind !== 'lead') return tally(skipped, c.reason);
    const mapped = mapToLead(parsed, { forwarded: c.forwarded });
    if (mapped.error) return tally(skipped, mapped.error);
    if (isInternalTest(mapped.row, parsed.headers)) return tally(skipped, 'internal test lead');
    candidates.push({ index, ...mapped });
  });

  const { kept, dupes } = dedupe(candidates);

  const { createClient } = await import('@supabase/supabase-js');
  const db = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
  const ids = kept.map((l) => l.row.id);
  const refs = kept.map((l) => l.row.import_ref).filter(Boolean);
  const emails = [...new Set(kept.map((l) => l.row.email))];
  const existing = { ids: new Set(), refs: new Set(), identical: new Set() };
  {
    const { data, error } = await db.from('leads').select('id,import_ref').or(`id.in.(${ids.join(',')})${refs.length ? `,import_ref.in.(${refs.map((r) => `"${r}"`).join(',')})` : ''}`);
    if (error) throw new Error(`select failed: ${error.message}`);
    for (const r of data || []) {
      existing.ids.add(r.id);
      if (r.import_ref) existing.refs.add(r.import_ref);
    }
    const { data: same, error: e2 } = await db.from('leads').select('email,created_at,size_preference').in('email', emails);
    if (e2) throw new Error(`select failed: ${e2.message}`);
    for (const r of same || []) existing.identical.add(`${r.email.toLowerCase()}|${new Date(r.created_at).toISOString()}|${r.size_preference}`);
  }
  const toInsert = [];
  let alreadyInDb = 0;
  for (const l of kept) {
    const r = l.row;
    const identicalKey = `${r.email.toLowerCase()}|${r.created_at}|${r.size_preference}`;
    if (existing.ids.has(r.id) || (r.import_ref && existing.refs.has(r.import_ref)) || existing.identical.has(identicalKey)) {
      l.action = 'already in DB';
      alreadyInDb++;
    } else {
      l.action = args.dryRun ? 'would insert' : 'insert';
      toInsert.push(l);
    }
  }

  // Redacted report.
  const byMonth = {};
  const bySize = {};
  const notStored = {};
  const misfits = [];
  for (const l of kept) {
    tally(byMonth, easternDay(l.row.created_at).slice(0, 7));
    tally(bySize, l.row.size_preference);
    for (const m of l.misfits) misfits.push({ file: l.index, ...m });
  }
  for (const l of kept) {
    if (l.row.time_on_site_seconds === null && l.row.raw_fields['Time on Site']) tally(notStored, 'Time on Site (minutes, rounded; raw_fields only)');
    if (l.row.raw_fields['Service Area']) tally(notStored, 'Service Area text (stored as in_service_area boolean + raw_fields)');
    if (l.row.raw_fields.Banners) tally(notStored, 'Banner lines (raw_fields.Banners only)');
  }
  const fieldCounts = {};
  for (const l of kept) for (const f of l.meta.templateFields) tally(fieldCounts, f);

  console.log(`Files seen (.eml): ${files.length}`);
  console.log(`Seller notifications parsed: ${candidates.length}`);
  console.log('Skipped by reason:', skipped);
  console.log(`Deduped (same email + Eastern day + size): ${dupes.length}${dupes.length ? ' -> files ' + dupes.map((d) => `#${d.index} dup of #${d.duplicateOf.index}`).join(', ') : ''}`);
  console.log(`Already in DB: ${alreadyInDb}`);
  console.log(`${args.dryRun ? 'Would insert' : 'Inserting'}: ${toInsert.length}`);
  if (kept.length) {
    const dates = kept.map((l) => l.row.created_at).sort();
    console.log(`Date range: ${dates[0]} .. ${dates[dates.length - 1]}`);
  }
  console.log('By month (Eastern):', byMonth);
  console.log('By size:', bySize);
  console.log('Template fields seen (leads carrying each):', fieldCounts);
  console.log('Kept only in raw_fields / approximated:', notStored);
  console.log(`Values that did not fit a CHECK: ${misfits.length}`, misfits.length ? misfits : '');
  printTable(
    kept.map((l) => ({
      file: `#${l.index}`,
      date: easternDay(l.row.created_at),
      size: l.row.size_preference,
      zip3: (l.row.delivery_zip || '').slice(0, 3),
      qty: l.row.quantity ?? '-',
      pay: l.row.payment_intent ?? '-',
      method: l.row.receive_method ?? '-',
      score: l.row.lead_score,
      source: `${l.row.first_touch_source ?? '-'}/${l.row.first_touch_medium ?? '-'}`,
      leadId: l.meta.leadIdInEmail ? 'email' : 'derived',
      action: l.action,
    })),
  );

  if (args.dryRun) {
    console.log('DRY RUN: nothing written.');
    return;
  }
  const inserted = [];
  for (const l of toInsert) {
    const { error } = await db.from('leads').insert(l.row);
    if (error) throw new Error(`insert failed for file #${l.index}: ${error.message}`);
    inserted.push(l.row.id);
  }
  console.log(`Inserted: ${inserted.length}`);
  if (args.idsOut) {
    fs.writeFileSync(args.idsOut, inserted.join('\n') + (inserted.length ? '\n' : ''));
    console.log(`Inserted ids written to ${args.idsOut}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((err) => {
    console.error(err.message || err);
    process.exit(1);
  });
}

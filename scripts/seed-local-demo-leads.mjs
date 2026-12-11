#!/usr/bin/env node
/**
 * LOCAL ONLY: seed (or remove) 40 clearly fake demo leads so /admin/reports has something to show.
 *
 * Every row is named "Demo Lead N" with email demo-N@example.com, spread over the last six months
 * with varied size, condition, use, timeline, ZIP (OH, KY, IN, WV and a few elsewhere), source and
 * status. A handful also get lead_emails rows (sent, dry_run and failed) so the email metrics and
 * the dry-run toggle have data. Values come from a fixed seed, so every run gives the same mix (dates are relative to today).
 *
 * Env (both required):
 *   SUPABASE_URL               MUST be http://127.0.0.1:<port> or http://localhost:<port>
 *   SUPABASE_SERVICE_ROLE_KEY  the LOCAL secret key from `npx -y supabase@3.2.0 status -o env`
 *
 * The script refuses to run against any other host. It never reads .env files, so a cloud key in
 * the repo .env cannot be picked up by accident.
 *
 * Usage:
 *   SUPABASE_URL=http://127.0.0.1:55421 SUPABASE_SERVICE_ROLE_KEY=<local secret> \
 *     node scripts/seed-local-demo-leads.mjs            insert (refuses if demo leads already exist)
 *   ... node scripts/seed-local-demo-leads.mjs --remove delete every demo-N@example.com lead
 *                                                       (their lead_emails cascade with them)
 *
 * created_at: set explicitly on insert. The leads immutability trigger is BEFORE UPDATE only, so a
 * past created_at on INSERT is allowed; status, lost_reason and status_changed_at are also set on
 * insert, so no update runs and lead_status_history gets no rows for demo leads.
 */
import { createClient } from '@supabase/supabase-js';

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error('Missing env: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are both required.');
  process.exit(1);
}
let host;
try {
  host = new URL(url).hostname;
} catch {
  console.error(`SUPABASE_URL is not a URL: ${url}`);
  process.exit(1);
}
if (!['127.0.0.1', 'localhost', '::1', '[::1]'].includes(host)) {
  console.error(`REFUSING: SUPABASE_URL host is "${host}". This script only runs against a local Supabase stack (127.0.0.1 / localhost).`);
  process.exit(1);
}

const db = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
const DEMO_PATTERN = 'demo-%@example.com';
const COUNT = 40;

async function existingDemoIds() {
  const { data, error } = await db.from('leads').select('id,email').like('email', DEMO_PATTERN);
  if (error) throw new Error(`select failed: ${error.message}`);
  // like() treats _ and % as wildcards; confirm the exact shape before touching anything.
  return (data || []).filter((r) => /^demo-\d+@example\.com$/.test(r.email)).map((r) => r.id);
}

async function remove() {
  const ids = await existingDemoIds();
  if (!ids.length) {
    console.log('No demo leads found; nothing to remove.');
    return;
  }
  const { error } = await db.from('leads').delete().in('id', ids);
  if (error) throw new Error(`delete failed: ${error.message}`);
  console.log(`Removed ${ids.length} demo leads (and their lead_emails, by cascade).`);
}

// Small deterministic PRNG (mulberry32) so the demo data is the same on every run.
function rng(seed) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function weighted(r, pairs) {
  const total = pairs.reduce((n, [, w]) => n + w, 0);
  let x = r() * total;
  for (const [v, w] of pairs) if ((x -= w) < 0) return v;
  return pairs[pairs.length - 1][0];
}

function build() {
  const r = rng(20261117);
  const now = Date.now();
  const DAY = 86400000;
  const zips = [['45202', 5], ['45011', 3], ['43215', 4], ['44114', 3], ['45402', 3], ['40502', 3], ['41011', 2], ['40202', 2], ['46204', 3], ['47130', 2], ['25301', 2], ['26101', 1], ['15222', 1], ['37203', 1]];
  const uses = [['Farm equipment storage', 4], ['Storage for tools', 3], ['Workshop', 2], ['Agricultural feed storage', 1], ['Business inventory', 2], ['Home office', 1], ['Moving storage', 2]];
  const sources = [
    [{ s: 'google', m: 'organic', ref: 'https://www.google.com/' }, 10],
    [{ s: 'direct', m: 'none', ref: null }, 5],
    [{ s: 'bing', m: 'organic', ref: 'https://www.bing.com/' }, 3],
    [{ s: 'facebook', m: 'social', ref: 'https://m.facebook.com/' }, 2],
    [{ s: 'google', m: 'cpc', ref: 'https://www.google.com/' }, 3],
    [{ s: null, m: null, ref: 'https://chatgpt.com/' }, 2],
  ];
  const landings = [['/', 4], ['/shipping-containers-for-sale/', 3], ['/price/', 3], ['/locations/ohio/cincinnati-shipping-containers/', 2], ['/rent-to-own/', 2], ['/blog/', 1]];
  const scoreFor = (size, cond, timeline, use, access) => {
    let s = size !== 'not_sure' ? 10 : 5;
    s += cond !== 'not_sure' ? 10 : 5;
    s += { asap: 20, '1_3_months': 15, '3_6_months': 10 }[timeline] ?? 8;
    const u = use.toLowerCase();
    s += u.includes('farm') || u.includes('equipment') || u.includes('agricultural') ? 15 : u.includes('storage') || u.includes('workshop') ? 10 : 5;
    s += access === 'easy' ? 5 : access === 'challenging' ? 3 : 2;
    return s;
  };

  const leads = [];
  for (let n = 1; n <= COUNT; n++) {
    const ageDays = Math.floor(r() * 182);
    const created = new Date(now - ageDays * DAY - Math.floor(r() * DAY));
    const size = weighted(r, [['40ft_hc', 5], ['40ft', 3], ['20ft', 4], ['not_sure', 1]]);
    const cond = weighted(r, [['wind_water_tight', 6], ['not_sure', 2]]);
    const timeline = weighted(r, [['asap', 3], ['1_3_months', 4], ['3_6_months', 2], ['researching', 2]]);
    const access = weighted(r, [['easy', 5], ['challenging', 2], ['not_sure', 1]]);
    const use = weighted(r, uses);
    const src = weighted(r, sources);
    // Older leads are more likely to have reached an outcome.
    const status = ageDays < 10
      ? weighted(r, [['new', 5], ['contacted', 2], ['quoted', 1]])
      : weighted(r, [['new', 1], ['contacted', 2], ['quoted', 2], ['won', 3], ['lost', 4]]);
    const lostReason = status === 'lost'
      ? weighted(r, [['price', 4], ['timing', 2], ['competitor', 2], ['no_response', 3], ['spam', 1], ['scammer', 1], ['unqualified', 1]])
      : null;
    const changed = status === 'new' ? null : new Date(created.getTime() + Math.floor(r() * 5 + 1) * DAY);
    leads.push({
      id: crypto.randomUUID(),
      created_at: created.toISOString(),
      name: `Demo Lead ${n}`,
      email: `demo-${n}@example.com`,
      phone: `555-010-${String(n).padStart(4, '0')}`,
      size_preference: size,
      condition_preference: cond,
      primary_use: use,
      delivery_zip: weighted(r, zips),
      site_access: access,
      timeline,
      buyer_notes: r() < 0.3 ? 'Demo lead: fake data for the local reports page.' : null,
      first_touch_source: src.s,
      first_touch_medium: src.m,
      landing_page: weighted(r, landings),
      pages_visited: [],
      referrer: src.ref,
      time_on_site_seconds: 30 + Math.floor(r() * 900),
      lead_score: scoreFor(size, cond, timeline, use, access),
      in_service_area: true,
      distance_miles: null,
      confirmation_email_sent_at: r() < 0.8 ? created.toISOString() : null,
      status,
      status_changed_at: changed && changed.getTime() < now ? changed.toISOString() : null,
      lost_reason: lostReason,
      outcome_date: (status === 'won' || status === 'lost') && changed ? changed.toISOString().slice(0, 10) : null,
      seller_notes: null,
    });
    const last = leads[leads.length - 1];
    last.confirmation_email_id = last.confirmation_email_sent_at ? `demo-confirmation-${n}` : null;
  }

  const emails = [];
  for (const lead of leads) {
    if (lead.status === 'new' || r() < 0.35) continue;
    const kinds = [weighted(r, [['sent', 6], ['dry_run', 3], ['failed', 1]])];
    if (r() < 0.3) kinds.push('sent');
    kinds.forEach((status, i) => {
      emails.push({
        lead_id: lead.id,
        to_email: lead.email,
        sent_by_email: 'admin@steelboxdirect.local',
        subject: `Demo email ${i + 1} to ${lead.name}`,
        body: 'Demo email body. Fake data for the local reports page; nothing was sent.',
        status,
        resend_id: status === 'sent' ? `demo-resend-${lead.email}-${i}` : status === 'dry_run' ? 'dry-run' : null,
        error: status === 'failed' ? 'Demo failure' : null,
        created_at: new Date(new Date(lead.created_at).getTime() + (i + 1) * 3600000).toISOString(),
      });
    });
  }
  return { leads, emails };
}

async function seed() {
  const existing = await existingDemoIds();
  if (existing.length) {
    console.error(`${existing.length} demo leads already exist. Run with --remove first.`);
    process.exit(1);
  }
  const { leads, emails } = build();
  const { error } = await db.from('leads').insert(leads);
  if (error) throw new Error(`lead insert failed: ${error.message}`);
  const { error: e2 } = await db.from('lead_emails').insert(emails);
  if (e2) throw new Error(`lead_emails insert failed: ${e2.message}`);
  const tally = (k) => leads.reduce((m, l) => ((m[l[k]] = (m[l[k]] || 0) + 1), m), {});
  console.log(`Inserted ${leads.length} demo leads and ${emails.length} demo lead_emails rows into ${url}.`);
  console.log('By status:', JSON.stringify(tally('status')));
  console.log('Oldest:', leads.map((l) => l.created_at).sort()[0], 'Newest:', leads.map((l) => l.created_at).sort().pop());
}

const run = process.argv.includes('--remove') ? remove : seed;
run().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});

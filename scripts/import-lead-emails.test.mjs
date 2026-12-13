// Unit tests for scripts/import-lead-emails.mjs. Fixtures in scripts/fixtures/lead-emails/ are
// SYNTHETIC (fake names, example.com/.org/.net addresses, 555-01xx phones) built from the
// submit-quote.ts seller-notification template, current and pre-quantity versions.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  parseEml,
  parseHeaders,
  decodeQuotedPrintable,
  decodeEncodedWords,
  parseNotificationBody,
  classify,
  mapToLead,
  isInternalTest,
  dedupe,
  easternDay,
  deterministicUuid,
  assertLocalUrl,
} from './import-lead-emails.mjs';

const FIX = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'lead-emails');
const load = (f) => parseEml(fs.readFileSync(path.join(FIX, f), 'utf8'));
const lead = (f) => {
  const p = load(f);
  const c = classify(p);
  assert.equal(c.kind, 'lead', `${f} should classify as a lead`);
  return { parsed: p, ...mapToLead(p, { forwarded: c.forwarded }) };
};

test('headers unfold continuation lines (folded subject)', () => {
  const h = parseHeaders('Subject: [ACTION NEEDED] New Quote Request - A -\n Score: 5\nTo: x@example.com');
  assert.equal(h.subject, '[ACTION NEEDED] New Quote Request - A - Score: 5');
  assert.equal(h.to, 'x@example.com');
});

test('quoted-printable: soft breaks and multi-byte UTF-8', () => {
  assert.equal(decodeQuotedPrintable('=E2=9A=A0=EF=B8=8F DATABASE =\nSAVE'), '⚠️ DATABASE SAVE');
});

test('RFC 2047 encoded-word subject', () => {
  assert.equal(decodeEncodedWords('=?UTF-8?Q?New_Quote_Request_-_X?='), 'New Quote Request - X');
  assert.equal(decodeEncodedWords('=?UTF-8?B?SGk=?='), 'Hi');
});

test('current template maps every field, including the new columns', () => {
  const { row, misfits, meta } = lead('01-current-rto.eml');
  assert.deepEqual(misfits, []);
  assert.equal(row.id, '11111111-2222-4333-8444-555555555555');
  assert.equal(meta.leadIdInEmail, true);
  assert.equal(row.created_at, '2026-10-26T14:53:37.000Z');
  assert.equal(row.name, 'Alice Example');
  assert.equal(row.email, 'alice@example.com');
  assert.equal(row.phone, '5550100001');
  assert.equal(row.size_preference, '40ft_hc');
  assert.equal(row.condition_preference, 'wind_water_tight');
  assert.equal(row.primary_use, 'Farm equipment storage');
  assert.equal(row.timeline, 'asap');
  assert.equal(row.site_access, 'challenging');
  assert.equal(row.delivery_zip, '45201');
  assert.equal(row.in_service_area, true);
  assert.equal(row.distance_miles, null);
  assert.equal(row.first_touch_source, 'chatgpt.com');
  assert.equal(row.first_touch_medium, null);
  assert.equal(row.landing_page, '/rent-to-own/');
  assert.deepEqual(row.pages_visited, ['/rent-to-own/', '/quote/']);
  assert.equal(row.calculator_result, null);
  assert.equal(row.time_on_site_seconds, null);
  assert.equal(row.lead_score, 58);
  assert.equal(row.priority_label, 'Priority');
  assert.equal(row.quantity, '2_4');
  assert.equal(row.payment_intent, 'rent_to_own');
  assert.equal(row.receive_method, 'delivery');
  assert.equal(row.status, 'new');
  assert.equal(row.import_source, 'email_import');
  assert.equal(row.import_ref, 'fixture-01@email.example.com');
  // Notes keep every line, including a "Label: value" line and a section heading word.
  assert.equal(row.buyer_notes, 'Gate code: 1234\nDELIVERY\nPlease call first, it is a long driveway.');
  assert.equal(row.raw_fields['Gate code'], undefined);
  assert.equal(row.raw_fields.Quantity, '2 to 4');
  assert.equal(row.raw_fields['Time on Site'], '4 minutes');
  assert.equal(row.raw_fields.Subject, '[ACTION NEEDED] New Quote Request - Alice Example - 40ft_hc - Score: 58');
  assert.equal(row.raw_fields.Banners.length, 2);
  assert.match(row.raw_fields.Banners[1], /RENT-TO-OWN/);
});

test('old template: missing new fields are null, legacy condition kept, misfit reported', () => {
  const { row, misfits, meta } = lead('03-old-template.eml');
  assert.equal(meta.leadIdInEmail, false);
  assert.equal(row.id, deterministicUuid('fixture-03@email.example.com'));
  assert.match(row.id, /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(row.quantity, null);
  assert.equal(row.payment_intent, null);
  assert.equal(row.receive_method, null);
  assert.equal(row.condition_preference, 'used_good');
  assert.equal(row.timeline, 'researching');
  assert.deepEqual(misfits, [{ column: 'timeline', value: 'next_spring', storedAs: 'researching' }]);
  assert.equal(row.raw_fields.Timeline, 'next_spring');
  assert.equal(row.delivery_zip, '40202');
  assert.equal(row.distance_miles, 42);
  assert.equal(row.in_service_area, false);
  assert.equal(row.buyer_notes, null);
  assert.equal(row.first_touch_source, null);
  assert.equal(row.landing_page, null);
  assert.deepEqual(row.pages_visited, []);
  assert.equal(row.lead_score, 30);
  assert.equal(row.priority_label, 'Standard');
});

test('HTML-only base64 body is decoded and parsed', () => {
  const { row, parsed } = lead('04-html-base64.eml');
  assert.match(parsed.headers.subject, /^\[ACTION NEEDED\] New Quote Request - Carol Placeholder/);
  assert.equal(row.email, 'carol@example.net');
  assert.equal(row.primary_use, 'Workshop & storage');
  assert.equal(row.receive_method, 'pickup');
  assert.equal(row.id, '22222222-3333-4444-8555-666666666666');
});

test('multipart/alternative prefers the text/plain part; bulk priority label kept', () => {
  const { row } = lead('05-multipart.eml');
  assert.equal(row.quantity, '20_plus');
  assert.equal(row.priority_label, 'BULK - Priority');
  assert.equal(row.timeline, 'researching');
});

test('forwarded notification uses the original send time', () => {
  const { row } = lead('12-forwarded.eml');
  assert.equal(row.created_at, '2026-11-05T09:15:00.000Z');
  assert.equal(row.email, 'frank@example.com');
});

test('classification of non-lead mail', () => {
  assert.deepEqual(classify(load('06-buyer-confirmation.eml')), { kind: 'skip', reason: 'buyer confirmation' });
  assert.deepEqual(classify(load('07-reply.eml')), { kind: 'skip', reason: 'reply' });
  assert.deepEqual(classify(load('08-unrelated.eml')), { kind: 'skip', reason: 'unrelated' });
  assert.equal(classify(load('11-callback.eml')).reason, 'callback request (email-only by design)');
});

test('internal test leads: "test" name, or the lead email is a notification recipient', () => {
  const t = lead('09-test-lead.eml');
  assert.equal(isInternalTest(t.row, t.parsed.headers), true);
  const r = lead('10-recipient-lead.eml');
  assert.equal(isInternalTest(r.row, r.parsed.headers), true);
  const real = lead('01-current-rto.eml');
  assert.equal(isInternalTest(real.row, real.parsed.headers), false);
  // "Testa" is a surname, not a test marker.
  assert.equal(isInternalTest({ name: 'Jo Testa', email: 'jo@example.com' }, { to: 'a@example.com' }), false);
});

test('dedupe: same email (case-insensitive) + Eastern day + size keeps the earliest', () => {
  const a = { index: 1, ...lead('01-current-rto.eml') };
  const b = { index: 2, ...lead('02-duplicate-of-01.eml') };
  const c = { index: 3, ...lead('03-old-template.eml') };
  const { kept, dupes } = dedupe([b, c, a]);
  assert.deepEqual(kept.map((k) => k.index).sort(), [1, 3]);
  assert.equal(dupes.length, 1);
  assert.equal(dupes[0].index, 2);
  assert.equal(dupes[0].duplicateOf.index, 1);
});

test('Eastern day boundary: 01:29 UTC is the previous day in New York', () => {
  assert.equal(easternDay('2026-06-14T01:29:37.000Z'), '2026-06-13');
});

test('deterministic UUID is stable', () => {
  assert.equal(deterministicUuid('x'), deterministicUuid('x'));
  assert.notEqual(deterministicUuid('x'), deterministicUuid('y'));
});

test('refuses non-local Supabase URLs', () => {
  assert.doesNotThrow(() => assertLocalUrl('http://127.0.0.1:55421'));
  assert.doesNotThrow(() => assertLocalUrl('http://localhost:55421'));
  assert.throws(() => assertLocalUrl('https://abcdefghijklmnopqrst.supabase.co'), /REFUSING/);
  assert.throws(() => assertLocalUrl('not a url'), /not a URL/);
});

test('parseNotificationBody never mines NOTES for fields', () => {
  const { fields } = parseNotificationBody('NEW QUOTE REQUEST\n\nLEAD DETAILS\nName: A\n\nNOTES\nEmail: other@example.com\n\nATTRIBUTION\nSource: x / y\n');
  assert.equal(fields.Name, 'A');
  assert.equal(fields.Email, undefined);
  assert.equal(fields.Notes, 'Email: other@example.com');
  assert.equal(fields.Source, 'x / y');
});

test('2026-11-17 template: Campaign and Referrer lines map to columns; "None" is null', () => {
  const p = load('01-current-rto.eml');
  const withTags = {
    ...p,
    text: p.text.replace(/^Source: (.*)$/m, 'Source: $1\nCampaign: crm_check\nClick IDs: gclid=abc\nReferrer: https://www.google.com/'),
  };
  const { row } = mapToLead(withTags);
  assert.equal(row.utm_campaign, 'crm_check');
  assert.equal(row.referrer, 'https://www.google.com/');
  assert.equal(row.raw_fields['Click IDs'], 'gclid=abc');
  const none = mapToLead({ ...p, text: p.text.replace(/^Source: (.*)$/m, 'Source: $1\nCampaign: None') }).row;
  assert.equal(none.utm_campaign, null);
  assert.equal(none.raw_fields.Campaign, 'None');
  assert.equal(lead('01-current-rto.eml').row.utm_campaign, null);
});

test('2026-11-19 template: mixed sizes, new quantity labels and Bulk details map without misfits', () => {
  const p = load('01-current-rto.eml');
  const mixed = {
    ...p,
    text: p.text
      .replace(/^Quantity: .*$/m, 'Quantity: 3 containers')
      .replace(/^Size: .*$/m, 'Size: 20ft x2, 40ft\nBulk details: two sites / gate code'),
  };
  const { row, misfits } = mapToLead(mixed);
  assert.equal(row.size_preference, '20ft');
  assert.equal(row.quantity, '3');
  assert.equal(row.raw_fields.Size, '20ft x2, 40ft');
  assert.equal(row.raw_fields['Bulk details'], 'two sites / gate code');
  assert.ok(!misfits.some((m) => m.column === 'size_preference'));
  const five = mapToLead({ ...p, text: p.text.replace(/^Quantity: .*$/m, 'Quantity: 5 or more') }).row;
  assert.equal(five.quantity, '5_plus');
});

test('not answered fields from the shortened quote form (2026-12-13) map back without misfits', () => {
  const p = load('01-current-rto.eml');
  const text = p.text
    .replace(/^Condition: .*$/m, 'Condition: wind_water_tight (not answered)')
    .replace(/^Use: .*$/m, 'Use: Not answered')
    .replace(/^Access: .*$/m, 'Access: Not answered');
  const { row, misfits } = mapToLead({ ...p, text });
  assert.deepEqual(misfits, []);
  assert.equal(row.condition_preference, 'wind_water_tight');
  assert.equal(row.primary_use, '');
  assert.equal(row.site_access, 'not_sure');
});

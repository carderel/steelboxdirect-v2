/**
 * EVERY QUOTE FIELD IS SAVED (owner rule 2026-11-17: "Every field should be saved")
 * ==================================================================================
 *
 * Pins, with Supabase and Resend mocked:
 *   - the insert carries quantity, payment_intent, receive_method, rto_bulk_requested,
 *     utm_campaign, priority_label and raw_fields (submission + computed + email map);
 *   - every "Label: value" in raw_fields.email appears in the seller email, so email and DB match;
 *   - the rent-to-own quantity rule: stored as not_sure + rto_bulk_requested, original kept;
 *   - the new attribution tags reach the email;
 *   - an odd optional value is stored, never a reason to fail;
 *   - if the full insert is rejected (e.g. the migration is not applied), the core row is retried
 *     and the lead is still saved.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

const insertMock = vi.fn();
const updateEqMock = vi.fn();
const sendMock = vi.fn();

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    from: () => ({
      insert: insertMock,
      update: () => ({ eq: updateEqMock }),
    }),
  }),
}));

vi.mock('resend', () => ({
  Resend: class {
    emails = { send: sendMock };
  },
}));

process.env.SUPABASE_URL = 'https://example.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-key';
process.env.RESEND_API_KEY = 'test-resend';
process.env.SELLER_EMAIL = 'doug@example.com';

const { POST } = await import('../pages/api/submit-quote');
const { RTO_BULK_SELLER_LINE } = await import('./rto-eligibility');

const NEW_COLUMNS = ['quantity', 'payment_intent', 'receive_method', 'rto_bulk_requested', 'utm_campaign', 'priority_label', 'raw_fields'];

const quote = {
  name: 'Test Buyer',
  email: 'buyer@example.com',
  phone: '5135550100',
  size_preference: '40ft',
  condition_preference: 'wind_water_tight',
  primary_use: 'storage',
  delivery_zip: '45202',
  site_access: 'easy',
  timeline: 'asap',
  quantity: '2_4',
  payment_intent: 'rent_to_own',
  receive_method: 'pickup',
  buyer_notes: 'Gate code at the farm',
  first_touch_source: 'test',
  first_touch_medium: 'cpc',
  utm_campaign: 'crm_check',
  utm_term: 'used containers',
  utm_content: 'ad_b',
  gclid: 'abc',
  landing_page: '/quote/',
  pages_visited: ['/quote/'],
  calculator_result: null,
  time_on_site_seconds: 125,
  referrer: 'https://www.google.com/',
};

async function submit(body: object) {
  const res = await POST({
    request: new Request('http://localhost/api/submit-quote', { method: 'POST', body: JSON.stringify(body) }),
  } as any);
  return { status: res.status, json: await res.json() };
}

const sellerEmail = () => sendMock.mock.calls.find(([m]) => ![m.to].flat().includes(quote.email))?.[0] ?? { text: '', subject: '' };

beforeEach(() => {
  insertMock.mockReset().mockResolvedValue({ error: null });
  updateEqMock.mockReset().mockResolvedValue({ error: null });
  sendMock.mockReset().mockResolvedValue({ data: { id: 'email-1' }, error: null });
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
});

describe('submit-quote stores every field', () => {
  it('writes every new column on the insert', async () => {
    const { json } = await submit(quote);
    expect(json.saved).toBe(true);
    expect(insertMock).toHaveBeenCalledTimes(1);
    const row = insertMock.mock.calls[0][0];
    expect(row).toMatchObject({
      id: json.leadId,
      quantity: '2_4',
      payment_intent: 'rent_to_own',
      receive_method: 'pickup',
      rto_bulk_requested: false,
      utm_campaign: 'crm_check',
      priority_label: json.priority,
      import_source: null,
    });
    expect(row.raw_fields.origin).toBe('live_form');
    expect(row.raw_fields.submission).toEqual(quote);
    expect(row.raw_fields.computed).toMatchObject({
      lead_score: json.score,
      priority_label: json.priority,
      bulk: false,
      rto_bulk_requested: false,
      in_service_area: true,
      time_on_site_seconds: 125,
    });
  });

  it('every field the seller email shows is in raw_fields.email, and vice versa', async () => {
    await submit(quote);
    const fields: Record<string, string> = insertMock.mock.calls[0][0].raw_fields.email;
    const { text } = sellerEmail();
    for (const [label, value] of Object.entries(fields)) {
      if (label === 'Banner') expect(text).toContain(`🔶 ${value}`);
      else if (label === 'Notes') expect(text).toContain(`NOTES\n${value}\n`);
      else expect(text).toContain(`${label}: ${value}\n`);
    }
    // Every "Label: value" line in the body (bar Lead ID, which is the row id) is in the map.
    const shown = text.split('\n').map((l: string) => l.match(/^([A-Za-z][A-Za-z ]+): (.*)$/)).filter(Boolean) as RegExpMatchArray[];
    for (const m of shown) {
      if (m[1] === 'Lead ID') continue;
      expect(fields[m[1]], m[1]).toBe(m[2]);
    }
    expect(fields).toMatchObject({
      Quantity: '2 to 4',
      Method: 'Self pick-up',
      Campaign: 'crm_check',
      Term: 'used containers',
      Content: 'ad_b',
      'Click IDs': 'gclid=abc',
      Referrer: 'https://www.google.com/',
      'Time on Site': '2 minutes',
    });
  });

  it('a lead without campaign tags shows Campaign: None and no optional lines', async () => {
    const { utm_campaign, utm_term, utm_content, gclid, referrer, ...plain } = quote;
    await submit(plain);
    const { text } = sellerEmail();
    expect(text).toContain('Campaign: None\n');
    for (const label of ['Term:', 'Content:', 'Click IDs:', 'Referrer:']) expect(text).not.toContain(label);
    expect(insertMock.mock.calls[0][0].utm_campaign).toBeNull();
  });

  it('over-cap rent-to-own: stored as not_sure with rto_bulk_requested, original kept', async () => {
    await submit({ ...quote, quantity: '5_9' });
    const row = insertMock.mock.calls[0][0];
    expect(row.payment_intent).toBe('not_sure');
    expect(row.rto_bulk_requested).toBe(true);
    expect(row.raw_fields.submission.payment_intent).toBe('rent_to_own');
    expect(row.raw_fields.email.Banner).toBe(RTO_BULK_SELLER_LINE);
    expect(sellerEmail().text).toContain(`🔶 ${RTO_BULK_SELLER_LINE}`);
  });

  it('bulk lead: priority_label is the label the email shows', async () => {
    const { json } = await submit({ ...quote, quantity: '20_plus', payment_intent: 'buy_outright' });
    const row = insertMock.mock.calls[0][0];
    expect(row.priority_label).toBe('BULK - Priority');
    expect(json.priority).toBe('BULK - Priority');
    expect(sellerEmail().text).toContain(`SCORE: ${json.score} - BULK - Priority`);
    expect(row.raw_fields.computed.seller_subject).toMatch(/^\[BULK\] New Quote Request/);
  });

  it('missing optional fields store what the email shows (old cached form)', async () => {
    const { quantity, payment_intent, receive_method, ...old } = quote;
    await submit(old);
    const row = insertMock.mock.calls[0][0];
    expect(row).toMatchObject({ quantity: '1', payment_intent: 'not_sure', receive_method: 'delivery' });
    expect(row.raw_fields.submission.quantity).toBeUndefined();
    expect(sellerEmail().text).toContain('Method: Tilt-bed delivery\n');
  });

  it('odd optional values are stored, never a reason to fail', async () => {
    const { json } = await submit({ ...quote, quantity: 3, utm_campaign: { a: 1 }, payment_intent: 'lease\u0000x', extra_field: 'kept' });
    expect(json.saved).toBe(true);
    expect(insertMock).toHaveBeenCalledTimes(1);
    const row = insertMock.mock.calls[0][0];
    expect(row.quantity).toBe('3');
    expect(row.utm_campaign).toBe('{"a":1}');
    expect(row.payment_intent).toBe('leasex');
    expect(row.raw_fields.submission.extra_field).toBe('kept');
    expect(JSON.stringify(row)).not.toContain('\\u0000');
    // A numeric 3 is the current form's '3' (2026-11-19), so it reads as the real label.
    expect(sellerEmail().text).toContain('Quantity: 3 containers\n');
  });

  it('falls back to the core columns when the full insert is rejected', async () => {
    insertMock
      .mockResolvedValueOnce({ error: { code: 'PGRST204', message: "Could not find the 'quantity' column of 'leads'" } })
      .mockResolvedValueOnce({ error: null });
    const { json } = await submit(quote);
    expect(json.saved).toBe(true);
    expect(insertMock).toHaveBeenCalledTimes(2);
    const core = insertMock.mock.calls[1][0];
    expect(core.id).toBe(json.leadId);
    for (const col of NEW_COLUMNS) expect(core).not.toHaveProperty(col);
    expect(sellerEmail().text).not.toContain('NOT SAVED');
  });

  it('falls back when the full insert throws, and reports unsaved if the core one fails too', async () => {
    insertMock.mockRejectedValueOnce(new Error('boom')).mockResolvedValueOnce({ error: { message: 'down' } });
    const { status, json } = await submit(quote);
    expect(status).toBe(200);
    expect(json.saved).toBe(false);
    expect(insertMock).toHaveBeenCalledTimes(2);
    expect(sellerEmail().text).toContain('(NOT SAVED to database)');
  });
});

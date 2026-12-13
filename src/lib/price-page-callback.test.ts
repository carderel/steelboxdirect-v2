/**
 * /price/ INLINE CALLBACK (2026-12-13). The shared CallbackForm sits under every /price/ answer that
 * has a ZIP, and the callback seller email (the record for a callback) carries the ZIP, the size and
 * the form source. Pages that pass no zip / source props send the old payload and get the old email.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const sendMock = vi.fn();

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    from: () => ({
      insert: vi.fn().mockResolvedValue({ error: null }),
      update: () => ({ eq: vi.fn().mockResolvedValue({ error: null }) }),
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

const { POST, resetRateLimitForTests, RATE_LIMIT_MAX } = await import('../pages/api/submit-quote');

const ROOT = join(import.meta.dirname, '..', '..');
const FORM_SRC = readFileSync(join(ROOT, 'src', 'components', 'CallbackForm.astro'), 'utf8');
const PAGE = readFileSync(join(ROOT, 'src', 'pages', 'price', 'index.astro'), 'utf8');

const callback = { leadType: 'callback', name: 'Caller', email: 'caller@example.com', phone: '5135550101' };

async function post(body: object, ip?: string) {
  const headers: Record<string, string> = {};
  if (ip) headers['CF-Connecting-IP'] = ip;
  return POST({
    request: new Request('http://localhost/api/submit-quote', { method: 'POST', headers, body: JSON.stringify(body) }),
  } as any);
}
const sellerMail = () => sendMock.mock.calls.find(([m]) => Array.isArray(m.to) && m.to.includes('doug@example.com'))?.[0];

beforeEach(() => {
  resetRateLimitForTests();
  sendMock.mockReset().mockResolvedValue({ data: { id: 'email-1' }, error: null });
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

describe('callback seller email with ZIP and source', () => {
  it('prints ZIP, Size and Form, and names the ZIP in the subject', async () => {
    const res = await post({ ...callback, size_preference: '20ft', delivery_zip: '45895', lead_source: 'price-page' });
    expect(res.status).toBe(200);
    const m = sellerMail();
    expect(m.text).toContain('Size: 20ft\nZIP: 45895\nForm: price-page\n\nATTRIBUTION');
    expect(m.subject).toBe('CALLBACK REQUESTED - Caller - (513) 555-0101 - 20ft - ZIP 45895');
  });

  it('a callback submitted from /price/ carries zip, size and the shown price in the email body', async () => {
    // Exactly what the CallbackForm script sends from /price/: dataset values from the rendered form.
    const ctx = '20ft $1,234 delivered to 45895, checked 2026-12-13';
    await post({ ...callback, size_preference: '20ft', delivery_zip: '45895', lead_source: 'price-page', price_context: ctx });
    const m = sellerMail();
    expect(m.text).toContain('Size: 20ft');
    expect(m.text).toContain('ZIP: 45895');
    expect(m.text).toContain('Form: price-page');
    expect(m.text).toContain(`Price shown: ${ctx}`);
  });

  it('drops a price context with a line break or over 200 characters', async () => {
    await post({ ...callback, price_context: 'a\nb' });
    expect(sellerMail().text).not.toContain('Price shown:');
    sendMock.mockClear();
    await post({ ...callback, price_context: 'x'.repeat(201) });
    expect(sellerMail().text).not.toContain('Price shown:');
  });

  it('leaves the email unchanged when no ZIP or source is sent (the other 26 pages)', async () => {
    await post({ ...callback, size_preference: '40ft' });
    const m = sellerMail();
    expect(m.text).not.toContain('ZIP:');
    expect(m.text).not.toContain('Form:');
    expect(m.text).not.toContain('Price shown:');
    expect(m.text).toContain('Size: 40ft\n\nATTRIBUTION');
    expect(m.subject).toBe('CALLBACK REQUESTED - Caller - (513) 555-0101 - 40ft');
  });

  it('drops a ZIP or source that fails the shape check instead of printing it', async () => {
    await post({ ...callback, delivery_zip: '4589\nBcc: x', lead_source: 'Price Page <script>' });
    const m = sellerMail();
    expect(m.text).not.toContain('ZIP:');
    expect(m.text).not.toContain('Form:');
    expect(m.subject).not.toContain('ZIP');
  });

  it('still honors the honeypot: nothing is sent', async () => {
    const res = await post({ ...callback, delivery_zip: '45895', lead_source: 'price-page', hp_x7: 'bot' });
    expect(res.status).toBe(200);
    expect(sendMock).not.toHaveBeenCalled();
  });

  it('still honors the submit rate limit', async () => {
    for (let i = 0; i < RATE_LIMIT_MAX; i++) await post({ ...callback, delivery_zip: '45895', lead_source: 'price-page' }, '203.0.113.7');
    const res = await post({ ...callback, delivery_zip: '45895', lead_source: 'price-page' }, '203.0.113.7');
    expect(res.status).toBe(429);
  });
});

describe('CallbackForm zip and source props', () => {
  it('sends delivery_zip and lead_source from data attributes, undefined when absent', () => {
    expect(FORM_SRC).toContain('delivery_zip: form.dataset.zip || undefined,');
    expect(FORM_SRC).toContain('lead_source: form.dataset.source || undefined,');
    expect(FORM_SRC).toContain('price_context: form.dataset.price || undefined,');
    expect(FORM_SRC).toContain('data-zip={dataZip} data-source={dataSource} data-price={dataPrice}');
  });

  it('only puts a 5 digit ZIP and a short slug on the form', () => {
    expect(FORM_SRC).toContain("zip && /^[0-9]{5}$/.test(zip) ? zip : undefined");
    expect(FORM_SRC).toContain("source && /^[a-z0-9-]{1,40}$/.test(source) ? source : undefined");
  });
});

describe('/price/ renders the callback block under every answer with a ZIP', () => {
  it('uses CallbackForm with the ZIP, size, price-page source and the prefilled /quote/ link', () => {
    const uses = PAGE.match(/<CallbackForm[^>]*\/>/g) ?? [];
    expect(uses.length).toBe(2);
    for (const u of uses) {
      expect(u).toContain('zip={zip}');
      expect(u).toContain('sizePreference={cbSize}');
      expect(u).toContain('source="price-page"');
      expect(u).toContain('quoteHref={quoteHref}');
      expect(u).toContain('priceContext={cbPriceContext}');
    }
  });

  it('shows it on the priced, not serviceable, error and rate limited views, not on a bad ZIP', () => {
    expect(PAGE).toContain("{(view === 'invalid' || view === 'not-serviceable' || view === 'error' || view === 'rate-limited') && (");
    expect(PAGE).toMatch(/\{view === 'invalid' \? \([\s\S]*?\) : \([\s\S]*?<CallbackForm/);
    expect(PAGE).toContain("const cbHeading = view === 'result' && lines.length > 0 ? 'Want Doug to confirm this price?'");
  });

  it('keeps the phone link next to the form', () => {
    expect(PAGE.match(/<p class="zp_cb_phone"><a class="btn-ghost" href=\{PHONE_TEL_HREF\}>Or call \{PHONE_DISPLAY\}<\/a><\/p>/g)?.length).toBe(2);
    expect(PAGE).not.toContain('(513) 546-2543</a></p>');
  });
});

/**
 * F3: HONEYPOT AND RATE LIMIT (2026-12-11, no paid service)
 * =========================================================
 *
 * Honeypot: both forms carry a hidden field (`hp_x7` on /quote/, `cb_hp_x7` on CallbackForm, sent
 *   to the API as `hp_x7`) that people never see or fill. The name, id and label deliberately match
 *   no autofill heuristic (no company, website, name, email or address), so a browser or password
 *   manager never fills it for a real buyer (review fix 2).
 *   - filled: log "honeypot", answer a normal-looking { success: true }, no insert, no email;
 *   - always stripped from the body before raw_fields, so it is never stored.
 * Rate limit: per instance, keyed on CF-Connecting-IP, 6 requests per 10 minutes, then a 429 whose
 *   message carries the phone number. Best effort only (Workers spread requests across instances);
 *   the Cloudflare WAF rule is the real control. With no CF-Connecting-IP (local dev, tests) there
 *   is no key, so no limit.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const insertMock = vi.fn();
const sendMock = vi.fn();

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    from: () => ({
      insert: insertMock,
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

const { POST, RATE_LIMIT_MAX, RATE_LIMIT_WINDOW_MS, RATE_LIMIT_MESSAGE, resetRateLimitForTests } = await import('../pages/api/submit-quote');
const { PHONE_DISPLAY } = await import('../data/contact');

const ROOT = join(import.meta.dirname, '..', '..');
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8');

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
};
const callback = { leadType: 'callback', name: 'Caller', email: 'caller@example.com', phone: '5135550101' };

async function submit(body: object, ip?: string) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (ip) headers['CF-Connecting-IP'] = ip;
  const res = await POST({
    request: new Request('http://localhost/api/submit-quote', { method: 'POST', headers, body: JSON.stringify(body) }),
  } as any);
  return { status: res.status, json: await res.json(), headers: res.headers };
}

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  resetRateLimitForTests();
  insertMock.mockReset().mockResolvedValue({ error: null });
  sendMock.mockReset().mockResolvedValue({ data: { id: 'email-1' }, error: null });
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
});

describe('honeypot', () => {
  it.each([['quote', quote], ['callback', callback]])('a filled honeypot on a %s: 200 { success: true }, no email, no insert', async (_l, body) => {
    const { status, json } = await submit({ ...body, hp_x7: 'http://spam.example' });
    expect(status).toBe(200);
    expect(json).toEqual({ success: true });
    expect(sendMock).not.toHaveBeenCalled();
    expect(insertMock).not.toHaveBeenCalled();
    expect(warn.mock.calls.flat().join(' ')).toContain('honeypot');
  });

  it('a non-string filled honeypot is caught too', async () => {
    const { json } = await submit({ ...quote, hp_x7: 1 });
    expect(json).toEqual({ success: true });
    expect(sendMock).not.toHaveBeenCalled();
  });

  it.each([[''], ['   '], [null]])('an empty honeypot (%j) is a normal lead and never reaches raw_fields or the email', async (v) => {
    const { status, json } = await submit({ ...quote, hp_x7: v });
    expect(status).toBe(200);
    expect(json.saved).toBe(true);
    const row = insertMock.mock.calls[0][0];
    expect(row.raw_fields.submission).not.toHaveProperty('hp_x7');
    expect(JSON.stringify(row)).not.toContain('hp_x7');
    for (const [m] of sendMock.mock.calls) expect(m.text).not.toContain('hp_x7');
  });

  const AUTOFILL_WORDS = /company|website|name|email|address/i;
  // The honeypot block: from its wrapper div to the closing </div>.
  const hpBlock = (src: string, cls: string) => src.match(new RegExp(`<div class="${cls}" aria-hidden="true">[\\s\\S]*?</div>`))?.[0] ?? '';

  it('the quote form carries the hidden field, named so no autofill heuristic matches it', () => {
    const page = read('src/pages/quote/index.astro');
    const block = hpBlock(page, 'quote_hp');
    const input = block.match(/<input[^>]*>/)?.[0] ?? '';
    expect(input).toContain('name="hp_x7"');
    expect(input).toContain('id="hp_x7"');
    expect(input).toContain('tabindex="-1"');
    expect(input).toContain('autocomplete="off"');
    expect(block).toContain('<label for="hp_x7">Leave this field empty</label>');
    // Only name/id/for values and the label text: the attribute keyword "name=" itself is fine.
    const values = [...block.matchAll(/(?:id|name|for)="([^"]*)"/g)].map((m) => m[1]);
    const label = block.match(/<label[^>]*>([^<]*)<\/label>/)?.[1] ?? '';
    for (const v of [...values, label]) expect(v).not.toMatch(AUTOFILL_WORDS);
    expect(page).not.toContain('company_website');
    // Off-screen, never display:none (bots that skip hidden inputs would miss it).
    expect(page).toMatch(/\.quote_hp \{ position: absolute; left: -10000px;/);
  });

  it('CallbackForm carries the field, with a prefixed id, and sends it as hp_x7', () => {
    const src = read('src/components/CallbackForm.astro');
    const block = hpBlock(src, 'cb-hp');
    const input = block.match(/<input[^>]*>/)?.[0] ?? '';
    expect(input).toContain('name="cb_hp_x7"');
    expect(input).toContain('id={ids.hp}');
    expect(input).toContain('tabindex="-1"');
    expect(input).toContain('autocomplete="off"');
    expect(src).toContain('hp: `${id}-cb-hp-x7`');
    expect(block).toContain('<label for={ids.hp}>Leave this field empty</label>');
    const values = [...block.matchAll(/(?:id|name|for)="([^"]*)"/g)].map((m) => m[1]);
    const label = block.match(/<label[^>]*>([^<]*)<\/label>/)?.[1] ?? '';
    for (const v of [...values, label, 'cb-hp-x7']) expect(v).not.toMatch(AUTOFILL_WORDS);
    expect(src).toContain("hp_x7: fd.get('cb_hp_x7') || ''");
    expect(src).not.toContain('company_website');
    expect(src).toMatch(/\.cb-hp \{ position: absolute; left: -10000px;/);
  });

  it('the server strips and checks hp_x7, and no longer knows company_website', () => {
    const api = read('src/pages/api/submit-quote.ts');
    expect(api).toContain("const HONEYPOT_FIELD = 'hp_x7';");
    expect(api).not.toContain('company_website');
  });

  it('no HTML comment about the honeypot is rendered (review fix 5)', () => {
    for (const p of ['src/pages/quote/index.astro', 'src/components/CallbackForm.astro']) {
      const htmlComments = read(p).match(/<!--[\s\S]*?-->/g) ?? [];
      for (const c of htmlComments) expect(c).not.toMatch(/honeypot|hp_x7|bot/i);
    }
  });
});

describe('rate limit', () => {
  const ip = '203.0.113.7';

  it('is about 6 requests per 10 minutes', () => {
    expect(RATE_LIMIT_MAX).toBe(6);
    expect(RATE_LIMIT_WINDOW_MS).toBe(10 * 60 * 1000);
  });

  it('the 7th request in the window gets a 429 with the phone number, and sends nothing', async () => {
    for (let i = 0; i < RATE_LIMIT_MAX; i++) expect((await submit(quote, ip)).status).toBe(200);
    sendMock.mockClear();
    const { status, json, headers } = await submit(quote, ip);
    expect(status).toBe(429);
    expect(json.error).toBe(RATE_LIMIT_MESSAGE);
    expect(RATE_LIMIT_MESSAGE).toContain(PHONE_DISPLAY);
    for (const code of [0x2013, 0x2014]) expect(RATE_LIMIT_MESSAGE).not.toContain(String.fromCharCode(code));
    expect(headers.get('Retry-After')).toBe('600');
    expect(sendMock).not.toHaveBeenCalled();
  });

  it('another address is not affected', async () => {
    for (let i = 0; i < RATE_LIMIT_MAX + 1; i++) await submit(quote, ip);
    expect((await submit(quote, '198.51.100.9')).status).toBe(200);
  });

  it('a buyer who corrects a phone-number 400 is not blocked within the limit', async () => {
    for (let i = 0; i < RATE_LIMIT_MAX - 1; i++) {
      expect((await submit({ ...quote, phone: '225' }, ip)).status).toBe(400);
    }
    const { status, json } = await submit(quote, ip);
    expect(status).toBe(200);
    expect(json.success).toBe(true);
  });

  it('the window slides: requests older than 10 minutes stop counting', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-11T12:00:00Z'));
    for (let i = 0; i < RATE_LIMIT_MAX; i++) await submit(callback, ip);
    expect((await submit(callback, ip)).status).toBe(429);
    vi.setSystemTime(new Date(Date.now() + RATE_LIMIT_WINDOW_MS + 1));
    expect((await submit(callback, ip)).status).toBe(200);
  });

  it('with no CF-Connecting-IP there is no key, so no limit (local dev)', async () => {
    for (let i = 0; i < RATE_LIMIT_MAX + 3; i++) expect((await submit(callback)).status).toBe(200);
  });

  it('the honeypot does not get a bot past the limit', async () => {
    for (let i = 0; i < RATE_LIMIT_MAX; i++) await submit({ ...quote, hp_x7: 'x' }, ip);
    expect((await submit(quote, ip)).status).toBe(429);
  });
});

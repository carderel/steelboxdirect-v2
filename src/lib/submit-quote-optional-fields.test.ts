/**
 * SHORTER QUOTE FORM (extra clicks audit, 2026-12-13).
 *
 * The /quote/ form stopped asking Condition (one real option) and made Primary use and Site access
 * optional. Pinned here:
 *   - a full quote without those three fields is accepted (200), saved and emailed;
 *   - the leads row gets QUOTE_DEFAULTS (its columns are NOT NULL, condition and access are CHECKed);
 *   - raw_fields.submission still shows exactly what the buyer sent, and
 *     raw_fields.computed.defaulted_fields names what was filled in;
 *   - Doug's email still shows Condition, Use and Access lines;
 *   - anything the buyer did send is kept as sent;
 *   - scoring tolerates the missing values;
 *   - the form markup matches (no condition field, autocomplete, numeric ZIP).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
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

const { POST, QUOTE_DEFAULTS, applyQuoteDefaults, calculateLeadScore } = await import('../pages/api/submit-quote');

const ROOT = join(import.meta.dirname, '..', '..');
const QUOTE_PAGE = readFileSync(join(ROOT, 'src', 'pages', 'quote', 'index.astro'), 'utf8');

// What the shortened form sends when the buyer skips both optional fields (blank strings, the way
// FormData reports an empty input and an unselected select). Condition is simply absent.
const short = {
  name: 'Short Form',
  email: 'short@example.com',
  phone: '5135550100',
  size_preference: '20ft',
  primary_use: '',
  delivery_zip: '45202',
  site_access: '',
  timeline: 'asap',
  payment_intent: 'buy_outright',
};

async function submit(body: object) {
  const res = await POST({
    request: new Request('http://localhost/api/submit-quote', { method: 'POST', body: JSON.stringify(body) }),
  } as any);
  return { status: res.status, json: await res.json() };
}
const sellerMail = () => sendMock.mock.calls.find(([m]) => Array.isArray(m.to) && m.to.includes('doug@example.com'))?.[0];
const firstRow = () => insertMock.mock.calls[0]?.[0] as Record<string, any>;

beforeEach(() => {
  insertMock.mockReset().mockResolvedValue({ error: null });
  sendMock.mockReset().mockResolvedValue({ data: { id: 'email-1' }, error: null });
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

describe('a quote without condition, use or access', () => {
  it('is accepted, saved and emailed', async () => {
    const { status, json } = await submit(short);
    expect(status).toBe(200);
    expect(json.saved).toBe(true);
    expect(sellerMail()).toBeTruthy();
  });

  it('stores the defaults in the NOT NULL columns', async () => {
    await submit(short);
    const row = firstRow();
    expect(row.condition_preference).toBe('wind_water_tight');
    expect(row.site_access).toBe('not_sure');
    expect(row.primary_use).toBe('');
  });

  it('keeps the submission as sent and names the defaulted fields', async () => {
    await submit(short);
    const raw = firstRow().raw_fields;
    expect(raw.submission).not.toHaveProperty('condition_preference');
    expect(raw.submission.site_access).toBe('');
    expect(raw.submission.primary_use).toBe('');
    expect(raw.computed.defaulted_fields.sort()).toEqual(['condition_preference', 'primary_use', 'site_access']);
  });

  it('still shows Condition, Use and Access in the seller email', async () => {
    await submit(short);
    const text: string = sellerMail().text;
    // Review fix 2026-12-13: a defaulted field must not read as the buyer's choice.
    expect(text).toContain('Condition: wind_water_tight (not answered)');
    expect(text).toContain('Use: Not answered');
    expect(text).toContain('Access: Not answered');
  });

  it('mirrors the not answered labels into raw_fields.email', async () => {
    await submit(short);
    const email = firstRow().raw_fields.email;
    expect(email.Condition).toBe('wind_water_tight (not answered)');
    expect(email.Access).toBe('Not answered');
    expect(email.Use).toBe('Not answered');
  });

  it('leaves the Condition line out of the buyer confirmation', async () => {
    await submit(short);
    const buyer = sendMock.mock.calls.find(([m]) => [m.to].flat().includes('short@example.com'))?.[0];
    expect(buyer).toBeTruthy();
    expect(buyer.text).not.toContain('Condition:');
    expect(buyer.text).toContain('- Size:');
  });

  it('accepts the fields being absent altogether (an old or hand-built body)', async () => {
    const { primary_use, site_access, ...bare } = short;
    const { status } = await submit(bare);
    expect(status).toBe(200);
    expect(firstRow().site_access).toBe('not_sure');
  });
});

describe('values the buyer did send are kept', () => {
  it('keeps a chosen condition, use and access', async () => {
    await submit({ ...short, condition_preference: 'not_sure', primary_use: 'Farm storage', site_access: 'easy' });
    const row = firstRow();
    expect(row.condition_preference).toBe('not_sure');
    expect(row.primary_use).toBe('Farm storage');
    expect(row.site_access).toBe('easy');
    expect(row.raw_fields.computed.defaulted_fields).toEqual([]);
    const text: string = sellerMail().text;
    expect(text).toContain('Use: Farm storage');
    expect(text).toContain('Condition: not_sure\n');
    expect(text).toContain('Access: easy\n');
    expect(text).not.toContain('not answered');
    const buyer = sendMock.mock.calls.find(([m]) => [m.to].flat().includes('short@example.com'))?.[0];
    expect(buyer.text).toContain('- Condition: Not sure yet');
  });

  it('applyQuoteDefaults fills only absent or blank values', () => {
    const { data, defaulted } = applyQuoteDefaults({ ...short, site_access: 'challenging', primary_use: '  ' } as any);
    expect(data.site_access).toBe('challenging');
    expect(data.primary_use).toBe(QUOTE_DEFAULTS.primary_use);
    expect(data.condition_preference).toBe(QUOTE_DEFAULTS.condition_preference);
    expect(defaulted.sort()).toEqual(['condition_preference', 'primary_use']);
  });

  it('still rejects a non-string optional field with a 400', async () => {
    for (const field of ['condition_preference', 'primary_use', 'site_access']) {
      const { status, json } = await submit({ ...short, [field]: 7 });
      expect(status).toBe(400);
      expect(json.error).toBe(`Invalid field: ${field}`);
    }
  });
});

describe('lead scoring tolerates the missing values', () => {
  it('scores a missing use and access like a blank use and not_sure access', () => {
    const base = { ...short, condition_preference: 'wind_water_tight' } as any;
    const { primary_use, site_access, ...missing } = base;
    expect(() => calculateLeadScore(missing)).not.toThrow();
    expect(calculateLeadScore(missing)).toBe(calculateLeadScore({ ...base, primary_use: '', site_access: 'not_sure' }));
  });
});

describe('the /quote/ form markup', () => {
  it('no longer renders the condition field', () => {
    expect(QUOTE_PAGE).not.toContain('name="condition_preference"');
  });

  it('makes primary use and site access optional', () => {
    const use = QUOTE_PAGE.match(/<input[^>]*id="primary_use"[^>]*>/)?.[0] ?? '';
    const access = QUOTE_PAGE.match(/<select[^>]*id="site_access"[^>]*>/)?.[0] ?? '';
    expect(use).toBeTruthy();
    expect(access).toBeTruthy();
    expect(use).not.toMatch(/\srequired\b/);
    expect(access).not.toMatch(/\srequired\b/);
  });

  it('carries autocomplete on name, email and ZIP, and a numeric ZIP keypad', () => {
    expect(QUOTE_PAGE.match(/<input[^>]*id="name"[^>]*>/)?.[0]).toContain('autocomplete="name"');
    expect(QUOTE_PAGE.match(/<input[^>]*id="email"[^>]*>/)?.[0]).toContain('autocomplete="email"');
    const zip = QUOTE_PAGE.match(/<input[^>]*id="delivery_zip"[^>]*>/)?.[0] ?? '';
    expect(zip).toContain('autocomplete="postal-code"');
    expect(zip).toContain('inputmode="numeric"');
    expect(zip).toContain('pattern="[0-9]{5}"');
    expect(zip).toMatch(/\srequired\b/);
  });
});

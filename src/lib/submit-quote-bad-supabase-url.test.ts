/**
 * REVIEW FIX 1: AN INVALID SUPABASE URL NEVER COSTS THE EMAILS (2026-12-11)
 * ==========================================================================
 *
 * getSupabase() returned createClient(...) directly, and the real createClient throws
 * "Invalid supabaseUrl" on anything that is not an http(s) URL (for example a placeholder such as
 * "disabled"). That throw happened inside the handler's try, so the buyer got a 500 and Doug got no
 * email. getSupabase() now catches it, logs once per instance, and returns null, so the lead takes
 * the same email-only path as a missing variable: 200, seller email flagged [ACTION NEEDED].
 *
 * The REAL @supabase/supabase-js is used here on purpose (no vi.mock), so the test exercises the
 * actual throw rather than a mock of it. Resend is mocked.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const sendMock = vi.fn();

vi.mock('resend', () => ({
  Resend: class {
    emails = { send: sendMock };
  },
}));

delete process.env.SUPABASE_URL;
process.env.PUBLIC_SUPABASE_URL = 'disabled';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-key';
process.env.RESEND_API_KEY = 'test-resend';
process.env.SELLER_EMAIL = 'doug@example.com';

const { POST } = await import('../pages/api/submit-quote');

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

async function submit(body: object) {
  const res = await POST({
    request: new Request('http://localhost/api/submit-quote', { method: 'POST', body: JSON.stringify(body) }),
  } as any);
  return { status: res.status, json: await res.json() };
}
const sellerMail = () => sendMock.mock.calls.find(([m]) => Array.isArray(m.to) && m.to.includes('doug@example.com'))?.[0];

let errorSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  sendMock.mockReset().mockResolvedValue({ data: { id: 'email-1' }, error: null });
  errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

describe("PUBLIC_SUPABASE_URL='disabled'", () => {
  it('the real client really does throw on this value (the premise of the fix)', async () => {
    const { createClient } = await import('@supabase/supabase-js');
    expect(() => createClient('disabled', 'k')).toThrow();
  });

  it('200, seller email sent with [ACTION NEEDED], buyer email sent, the URL error logged once', async () => {
    const first = await submit(quote);
    expect(first.status).toBe(200);
    expect(first.json.success).toBe(true);
    expect(first.json.saved).toBe(false);
    expect(first.json.sellerNotified).toBe(true);
    expect(sellerMail().subject.startsWith('[ACTION NEEDED] ')).toBe(true);
    expect(sellerMail().text).toContain('DATABASE SAVE FAILED');
    expect(sendMock.mock.calls.some(([m]) => Array.isArray(m.to) && m.to.includes(quote.email))).toBe(true);

    const second = await submit(quote);
    expect(second.status).toBe(200);
    const urlErrors = errorSpy.mock.calls.flat().filter((a) => typeof a === 'string' && a.includes('Supabase client could not be created'));
    expect(urlErrors).toHaveLength(1);
  });
});

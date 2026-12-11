/**
 * REVIEW FIXES 3 AND 4: EMAIL HEADER HARDENING (2026-12-11)
 * ==========================================================
 *
 * 3. CR/LF in name, size or phone is collapsed to a space before either seller subject is built
 *    (quote and callback), so a hand-built body cannot break a subject across header lines.
 * 4. The buyer confirmation (quote and callback) is sent only when the buyer address passes
 *    isSafeReplyTo, and always as `to: [address]`. The seller email still always sends.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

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

const { POST, sellerSubject } = await import('../pages/api/submit-quote');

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

async function submit(body: object) {
  const res = await POST({
    request: new Request('http://localhost/api/submit-quote', { method: 'POST', body: JSON.stringify(body) }),
  } as any);
  return { status: res.status, json: await res.json() };
}
const isSeller = (m: any) => Array.isArray(m.to) && m.to.includes('doug@example.com');
const sellerMail = () => sendMock.mock.calls.map(([m]) => m).find(isSeller);
const buyerMails = () => sendMock.mock.calls.map(([m]) => m).filter((m) => !isSeller(m));

beforeEach(() => {
  sendMock.mockReset().mockResolvedValue({ data: { id: 'email-1' }, error: null });
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

describe('fix 3: no CR/LF in seller subjects', () => {
  it('quote: name and size with CR/LF become single spaces', async () => {
    await submit({ ...quote, name: 'Eve\r\nBcc: x@example.com', size_preference: '40ft\n\rX' });
    const subject = sellerMail().subject as string;
    expect(subject).not.toMatch(/[\r\n]/);
    expect(subject).toContain('Eve Bcc: x@example.com');
    expect(subject).toContain('40ft X');
  });

  it('sellerSubject itself strips CR/LF (name, size)', () => {
    const s = sellerSubject({ ...quote, name: 'A\nB', size_preference: '20ft\r' } as any, 40, true);
    expect(s).not.toMatch(/[\r\n]/);
    expect(s).toContain('A B');
  });

  it('callback: name, phone and size with CR/LF become single spaces', async () => {
    await submit({ ...callback, name: 'Mal\r\nlory', size_preference: '20ft\r\nInjected: 1' });
    const subject = sellerMail().subject as string;
    expect(subject).not.toMatch(/[\r\n]/);
    expect(subject).toContain('Mal lory');
    expect(subject).toContain('20ft Injected: 1');
  });
});

describe('fix 4: buyer confirmation only to a safe address, as an array', () => {
  it.each([['quote', quote], ['callback', callback]])('%s: a safe address gets to: [address]', async (_l, body) => {
    await submit(body);
    const buyer = buyerMails();
    expect(buyer).toHaveLength(1);
    expect(buyer[0].to).toEqual([(body as any).email]);
  });

  it.each([
    ['header injection', 'buyer@example.com\r\nBcc: x@example.com'],
    ['two addresses', 'a@example.com,b@example.com'],
    ['no dotted domain', 'buyer@localhost'],
  ])('quote: an unsafe address (%s) gets no buyer email, the seller email still sends', async (_l, email) => {
    const { status, json } = await submit({ ...quote, email });
    expect(status).toBe(200);
    expect(json.sellerNotified).toBe(true);
    expect(json.buyerConfirmed).toBe(false);
    expect(sellerMail()).toBeTruthy();
    expect(buyerMails()).toHaveLength(0);
  });

  it('callback: an unsafe address gets no buyer email, the seller email still sends', async () => {
    const { status, json } = await submit({ ...callback, email: 'a@example.com;b@example.com' });
    expect(status).toBe(200);
    expect(json.sellerNotified).toBe(true);
    expect(sellerMail()).toBeTruthy();
    expect(buyerMails()).toHaveLength(0);
  });
});

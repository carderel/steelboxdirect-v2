/**
 * F2: REPLY-TO ADDRESSES (2026-12-11, owner-confirmed)
 * ====================================================
 *
 * Buyer emails say "reply to this email", but they come from noreply@, so replies went nowhere.
 *   - Buyer emails (quote and callback): reply_to = BUYER_REPLY_TO, default doug@steelboxdirect.com.
 *   - Seller emails (quote and callback): reply_to = the buyer's address, ONLY when it passes a
 *     simple check (no CR/LF, one @, a dotted domain, at most 254 characters). Otherwise omitted.
 *   - If Resend rejects a seller send that carried reply_to, it is retried once without it: a bad
 *     buyer address must never cost Doug the alert.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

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
delete process.env.BUYER_REPLY_TO;

const { POST, DEFAULT_BUYER_REPLY_TO, isSafeReplyTo } = await import('../pages/api/submit-quote');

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

async function submit(body: object, locals?: object) {
  const res = await POST({
    request: new Request('http://localhost/api/submit-quote', { method: 'POST', body: JSON.stringify(body) }),
    locals,
  } as any);
  return { status: res.status, json: await res.json() };
}
const isSeller = (m: any) => Array.isArray(m.to) && m.to.includes('doug@example.com');
const sellerCalls = () => sendMock.mock.calls.map(([m]) => m).filter(isSeller);
const buyerMail = () => sendMock.mock.calls.map(([m]) => m).find((m) => !isSeller(m));

beforeEach(() => {
  sendMock.mockReset().mockResolvedValue({ data: { id: 'email-1' }, error: null });
  delete process.env.BUYER_REPLY_TO;
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  delete process.env.BUYER_REPLY_TO;
});

describe('buyer emails reply to Doug', () => {
  it('the default is doug@steelboxdirect.com', () => {
    expect(DEFAULT_BUYER_REPLY_TO).toBe('doug@steelboxdirect.com');
  });

  it.each([['quote', quote], ['callback', callback]])('%s buyer email uses the default', async (_l, body) => {
    await submit(body);
    expect(buyerMail().reply_to).toBe('doug@steelboxdirect.com');
    expect(buyerMail().from).toBe('Steel Box Direct <noreply@steelboxdirect.com>');
  });

  it.each([['quote', quote], ['callback', callback]])('%s buyer email uses BUYER_REPLY_TO when set', async (_l, body) => {
    process.env.BUYER_REPLY_TO = 'sales@example.com';
    await submit(body);
    expect(buyerMail().reply_to).toBe('sales@example.com');
  });

  it('reads locals.runtime.env.BUYER_REPLY_TO when the process env has none', async () => {
    await submit(quote, { runtime: { env: { BUYER_REPLY_TO: 'runtime@example.com' } } });
    expect(buyerMail().reply_to).toBe('runtime@example.com');
  });

  it('an unusable override falls back to the default', async () => {
    process.env.BUYER_REPLY_TO = 'not an address';
    await submit(quote);
    expect(buyerMail().reply_to).toBe('doug@steelboxdirect.com');
  });
});

describe("seller emails reply to the buyer", () => {
  it.each([['quote', quote], ['callback', callback]])('%s seller email has reply_to = buyer address', async (_l, body) => {
    await submit(body);
    expect(sellerCalls()).toHaveLength(1);
    expect(sellerCalls()[0].reply_to).toBe((body as any).email);
  });

  it.each([
    ['no dot in the domain', 'buyer@localhost'],
    ['header injection', 'buyer@example.com\r\nBcc: x@example.com'],
    ['two @', 'a@b@example.com'],
    ['a space', 'buy er@example.com'],
    ['too long', `${'a'.repeat(250)}@example.com`],
  ])('an invalid address (%s) is left out, and the alert still goes', async (_l, email) => {
    const { json } = await submit({ ...quote, email });
    expect(json.sellerNotified).toBe(true);
    expect(sellerCalls()).toHaveLength(1);
    expect(sellerCalls()[0]).not.toHaveProperty('reply_to');
  });

  it.each([['quote', quote], ['callback', callback]])('%s: a rejected send with reply_to is retried once without it', async (_l, body) => {
    sendMock.mockImplementation(async (m: any) =>
      isSeller(m) && m.reply_to
        ? { data: null, error: { statusCode: 422, name: 'validation_error', message: 'Invalid `reply_to` field.' } }
        : { data: { id: 'email-2' }, error: null },
    );
    const { json } = await submit(body);
    expect(json.sellerNotified).toBe(true);
    const calls = sellerCalls();
    expect(calls).toHaveLength(2);
    expect(calls[0].reply_to).toBe((body as any).email);
    expect(calls[1]).not.toHaveProperty('reply_to');
    expect(calls[1].text).toBe(calls[0].text);
    expect(calls[1].subject).toBe(calls[0].subject);
  });

  it('a thrown send with reply_to is retried once without it', async () => {
    let first = true;
    sendMock.mockImplementation(async (m: any) => {
      if (isSeller(m) && first) { first = false; throw new Error('network'); }
      return { data: { id: 'email-3' }, error: null };
    });
    const { json } = await submit(quote);
    expect(json.sellerNotified).toBe(true);
    expect(sellerCalls()).toHaveLength(2);
  });

  it('a send without reply_to that fails is not retried', async () => {
    sendMock.mockImplementation(async (m: any) =>
      isSeller(m) ? { data: null, error: { statusCode: 500, message: 'down' } } : { data: { id: 'b' }, error: null },
    );
    const { json } = await submit({ ...quote, email: 'buyer@localhost' });
    expect(json.sellerNotified).toBe(false);
    expect(sellerCalls()).toHaveLength(1);
  });
});

describe('isSafeReplyTo', () => {
  it.each(['a@example.com', 'first.last+tag@sub.example.co.uk'])('accepts %s', (v) => expect(isSafeReplyTo(v)).toBe(true));
  it.each([undefined, null, 5, '', 'a@b', '@example.com', 'a@.com', 'a@example.', 'a@example.com\n', 'a,b@example.com', '<a@example.com>'])(
    'rejects %j',
    (v) => expect(isSafeReplyTo(v)).toBe(false),
  );
});

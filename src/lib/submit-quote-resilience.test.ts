/**
 * F1: THE EMAILS NEVER DEPEND ON SUPABASE (2026-12-11)
 * =====================================================
 *
 * Before this, POST called getClients() first, and getClients() threw when either Supabase
 * variable was missing: a 500 before any email, so the lead was lost. A database that hung instead
 * of failing held up both emails with no limit, and a non-string required field (a hand-built JSON
 * body with primary_use: 3) passed the presence check and then threw inside scoring: another 500
 * with no email.
 *
 * Pinned here, with Supabase and Resend mocked:
 *   - no Supabase variables: 200, seller email sent with [ACTION NEEDED], buyer email sent;
 *   - the insert throws: the same outcome;
 *   - the insert never resolves: the request still finishes, bounded by the DB deadline;
 *   - the Resend key is missing: 500 (there is no other way to capture the lead);
 *   - a non-string required field: 400, never 500, and no email;
 *   - an odd optional value (numeric notes) is still tolerated;
 *   - the client is created with persistSession off and a timeout-signalling fetch.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const insertMock = vi.fn();
const updateEqMock = vi.fn();
const sendMock = vi.fn();
const createClientMock = vi.fn();

vi.mock('@supabase/supabase-js', () => ({
  createClient: (...args: unknown[]) => {
    createClientMock(...args);
    return {
      from: () => ({
        insert: insertMock,
        update: () => ({ eq: updateEqMock }),
      }),
    };
  },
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

const { POST, DB_TIMEOUT_MS } = await import('../pages/api/submit-quote');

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

function post(body: object) {
  return POST({
    request: new Request('http://localhost/api/submit-quote', { method: 'POST', body: JSON.stringify(body) }),
  } as any);
}
async function submit(body: object) {
  const res = await post(body);
  return { status: res.status, json: await res.json() };
}
const sellerMail = () => sendMock.mock.calls.find(([m]) => Array.isArray(m.to) && m.to.includes('doug@example.com'))?.[0];
const buyerMail = (to = quote.email) => sendMock.mock.calls.find(([m]) => [m.to].flat().includes(to))?.[0];

const saved = { ...process.env };

beforeEach(() => {
  insertMock.mockReset().mockResolvedValue({ error: null });
  updateEqMock.mockReset().mockResolvedValue({ error: null });
  sendMock.mockReset().mockResolvedValue({ data: { id: 'email-1' }, error: null });
  createClientMock.mockReset();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  for (const k of ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'RESEND_API_KEY']) process.env[k] = saved[k];
  vi.useRealTimers();
});

describe('no Supabase variables', () => {
  it.each([['SUPABASE_URL'], ['SUPABASE_SERVICE_ROLE_KEY']])('missing %s: 200, both emails, flagged, no insert', async (name) => {
    delete process.env[name];
    const { status, json } = await submit(quote);
    expect(status).toBe(200);
    expect(json.success).toBe(true);
    expect(json.saved).toBe(false);
    expect(json.sellerNotified).toBe(true);
    expect(insertMock).not.toHaveBeenCalled();
    expect(createClientMock).not.toHaveBeenCalled();
    expect(sellerMail().subject.startsWith('[ACTION NEEDED] ')).toBe(true);
    expect(sellerMail().text).toContain('DATABASE SAVE FAILED');
    expect(buyerMail()).toBeTruthy();
    expect(updateEqMock).not.toHaveBeenCalled();
  });

  it('a callback still goes through', async () => {
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    const { status, json } = await submit(callback);
    expect(status).toBe(200);
    expect(json.sellerNotified).toBe(true);
    expect(sellerMail().subject).toContain('CALLBACK REQUESTED');
    expect(buyerMail(callback.email)).toBeTruthy();
  });
});

describe('a broken database', () => {
  it('insert throws: 200, both emails, flagged', async () => {
    insertMock.mockRejectedValue(new Error('getaddrinfo ENOTFOUND'));
    const { status, json } = await submit(quote);
    expect(status).toBe(200);
    expect(json.saved).toBe(false);
    expect(sellerMail().subject.startsWith('[ACTION NEEDED] ')).toBe(true);
    expect(buyerMail()).toBeTruthy();
  });

  it('insert never resolves: the request still finishes, flagged, within two DB deadlines', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    insertMock.mockImplementation(() => new Promise(() => {}));
    let done = false;
    const pending = Promise.resolve(post(quote)).then((r: Response) => { done = true; return r; });
    await vi.advanceTimersByTimeAsync(DB_TIMEOUT_MS - 1);
    expect(done).toBe(false);
    // Full row, then the core-row retry: each gets one deadline, so two deadlines in total.
    await vi.advanceTimersByTimeAsync(DB_TIMEOUT_MS + 1);
    const res = await pending;
    expect(done).toBe(true);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.saved).toBe(false);
    expect(sellerMail().subject.startsWith('[ACTION NEEDED] ')).toBe(true);
    expect(buyerMail()).toBeTruthy();
  });

  it('the DB deadline is about 4 seconds', () => {
    expect(DB_TIMEOUT_MS).toBe(4000);
  });

  it('creates the client with persistSession off and a fetch that carries a timeout signal', async () => {
    await submit(quote);
    expect(createClientMock).toHaveBeenCalledTimes(1);
    const [, , options] = createClientMock.mock.calls[0] as [string, string, any];
    expect(options.auth.persistSession).toBe(false);
    expect(typeof options.global.fetch).toBe('function');
    const realFetch = globalThis.fetch;
    const seen: RequestInit[] = [];
    globalThis.fetch = (async (_i: any, init?: RequestInit) => { seen.push(init ?? {}); return new Response('{}'); }) as any;
    try {
      await options.global.fetch('https://example.supabase.co/rest/v1/leads', { method: 'POST' });
    } finally {
      globalThis.fetch = realFetch;
    }
    expect(seen[0].signal).toBeInstanceOf(AbortSignal);
    expect(seen[0].method).toBe('POST');
  });
});

describe('Resend key missing', () => {
  it('returns 500 (no way to capture the lead)', async () => {
    delete process.env.RESEND_API_KEY;
    const { status } = await submit(quote);
    expect(status).toBe(500);
    expect(sendMock).not.toHaveBeenCalled();
  });
});

describe('required fields are type-safe', () => {
  it.each([
    ['primary_use', 3],
    ['primary_use', { a: 1 }],
    ['name', ['x']],
    ['email', true],
    ['phone', 5135550100],
    ['timeline', 7],
  ])('non-string %s (%j) is a 400 naming the field, not a 500', async (field, value) => {
    const { status, json } = await submit({ ...quote, [field]: value });
    expect(status).toBe(400);
    expect(json.error).toBe(`Invalid field: ${field}`);
    expect(sendMock).not.toHaveBeenCalled();
    expect(insertMock).not.toHaveBeenCalled();
  });

  it('a non-string callback field is a 400 too', async () => {
    const { status, json } = await submit({ ...callback, name: 42 });
    expect(status).toBe(400);
    expect(json.error).toBe('Invalid field: name');
  });

  it('a blank or whitespace-only required field is still "Missing required field"', async () => {
    // primary_use was the example here until 2026-12-13, when it became optional (QUOTE_DEFAULTS).
    expect((await submit({ ...quote, timeline: '' })).json.error).toBe('Missing required field: timeline');
    expect((await submit({ ...quote, name: '   ' })).json.error).toBe('Missing required field: name');
  });

  it('an odd optional value (numeric notes) is tolerated, never a 500', async () => {
    const { status, json } = await submit({ ...quote, buyer_notes: 12345678901234 });
    expect(status).toBe(200);
    expect(json.saved).toBe(true);
  });
});

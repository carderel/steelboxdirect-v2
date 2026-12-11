/**
 * CALLBACK JOURNEY: the CALLBACK REQUESTED seller email carries the same ATTRIBUTION block as the
 * NEW QUOTE REQUEST email (owner request 2026-12-02). For a callback the email is the only record,
 * so the journey has nowhere else to live. Missing fields read Unknown / Not used, never fail.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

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

const { POST } = await import('../pages/api/submit-quote');

const journey = {
  first_touch_source: 'google',
  first_touch_medium: 'organic',
  landing_page: '/blog/20ft-vs-40ft-shipping-container/',
  pages_visited: ['/blog/20ft-vs-40ft-shipping-container/', '/shipping-containers-for-sale/40ft-high-cube/'],
  calculator_result: '40ft_hc',
  time_on_site_seconds: 300,
};
const callback = {
  leadType: 'callback',
  name: 'Caller',
  email: 'caller@example.com',
  phone: '5135550101',
  size_preference: '40ft_hc',
};
const fullQuote = {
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

async function sellerText(body: object): Promise<string> {
  const res = await POST({
    request: new Request('http://localhost/api/submit-quote', { method: 'POST', body: JSON.stringify(body) }),
  } as any);
  expect(res.status).toBe(200);
  const seller = sendMock.mock.calls.find(([m]) => Array.isArray(m.to) && m.to.includes('doug@example.com'))?.[0];
  expect(seller).toBeTruthy();
  return seller.text as string;
}

const BLOCK = [
  'ATTRIBUTION',
  'Source: google / organic',
  'Campaign: None',
  'Landing Page: /blog/20ft-vs-40ft-shipping-container/',
  'Pages Visited: /blog/20ft-vs-40ft-shipping-container/, /shipping-containers-for-sale/40ft-high-cube/',
  'Calculator Result: 40ft_hc',
  'Time on Site: 5 minutes',
].join('\n');

beforeEach(() => {
  insertMock.mockReset().mockResolvedValue({ error: null });
  sendMock.mockReset().mockResolvedValue({ data: { id: 'email-1' }, error: null });
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

describe('callback seller email journey', () => {
  it('puts the ATTRIBUTION block after Size and before the dashboard line', async () => {
    const text = await sellerText({ ...callback, ...journey });
    expect(text).toContain(`Size: 40ft_hc\n\n${BLOCK}\n\nNOT in the seller dashboard`);
  });

  it('reads Unknown / Not used when the form sent no journey', async () => {
    const text = await sellerText(callback);
    expect(text).toContain(
      'ATTRIBUTION\nSource: Unknown / Unknown\nCampaign: None\nLanding Page: Unknown\nPages Visited: Unknown\nCalculator Result: Not used\nTime on Site: Unknown\n\nNOT in the seller dashboard',
    );
  });

  it('carries campaign tags, click IDs and referrer exactly like the quote email', async () => {
    const extra = { utm_campaign: 'spring', utm_term: 'container', gclid: 'abc', referrer: 'https://www.google.com/' };
    const cb = await sellerText({ ...callback, ...journey, ...extra });
    sendMock.mockClear();
    const quote = await sellerText({ ...fullQuote, ...journey, ...extra });
    const block = (t: string) => t.slice(t.indexOf('ATTRIBUTION'), t.indexOf('\n\n', t.indexOf('ATTRIBUTION')));
    expect(block(cb)).toContain('Campaign: spring\nTerm: container\nClick IDs: gclid=abc\nReferrer: https://www.google.com/\nLanding Page:');
    expect(block(cb)).toBe(block(quote));
  });

  it('the quote email block is byte-identical to the callback one', async () => {
    const quote = await sellerText({ ...fullQuote, ...journey });
    expect(quote).toContain(`None provided\n\n${BLOCK}\n\nSCORE:`);
  });
});

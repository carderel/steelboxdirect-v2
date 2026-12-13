/**
 * CALLBACK FORM ROLLOUT (audit item 7b, 2026-12-09). CallbackForm left the product template for the
 * conex, rent to own, home state and city pages. Three things must stay true:
 *   1. The browser still sends exactly the fields submit-quote.ts reads for a callback.
 *   2. A callback from a page with no size is accepted, and the seller email simply has no Size line.
 *   3. Ids are per instance and the script binds per block, so two blocks on one page cannot collide.
 * submit-quote.ts itself is out of scope for this release and is not edited.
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

const { POST } = await import('../pages/api/submit-quote');

const ROOT = join(import.meta.dirname, '..', '..');
const FORM_SRC = readFileSync(join(ROOT, 'src', 'components', 'CallbackForm.astro'), 'utf8');

beforeEach(() => {
  sendMock.mockReset().mockResolvedValue({ data: { id: 'email-1' }, error: null });
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

describe('CallbackForm payload matches the callback API', () => {
  it('sends leadType callback with name, phone, email and size_preference keys', () => {
    for (const key of ["leadType: 'callback'", 'name:', 'phone:', 'email:', 'size_preference:']) {
      expect(FORM_SRC).toContain(key);
    }
    expect(FORM_SRC).toContain("fetch('/api/submit-quote'");
  });

  it('accepts a callback with no size and leaves the Size line out of the seller email', async () => {
    // What the browser sends from a page with no size: size_preference undefined is dropped by
    // JSON.stringify, so the key is simply absent.
    const body = JSON.stringify({ leadType: 'callback', name: 'Caller', email: 'caller@example.com', phone: '5135550101', size_preference: undefined });
    expect(body).not.toContain('size_preference');
    const res = await POST({ request: new Request('http://localhost/api/submit-quote', { method: 'POST', body }) } as any);
    expect(res.status).toBe(200);
    const seller = sendMock.mock.calls.find(([m]) => Array.isArray(m.to) && m.to.includes('doug@example.com'))?.[0];
    expect(seller).toBeTruthy();
    expect(seller.text).not.toContain('Size:');
  });
});

describe('CallbackForm is safe to render more than once', () => {
  it('builds every id from the id prop', () => {
    expect(FORM_SRC).not.toMatch(/\sid="cb-/);
    expect(FORM_SRC).toMatch(/id=\{ids\.form\}/);
  });

  it('binds each block through its own root, never document.getElementById', () => {
    expect(FORM_SRC).not.toContain('getElementById(');
    expect(FORM_SRC).toContain("querySelectorAll<HTMLElement>('[data-cb-root]')");
  });

  it('keeps the product page ids exactly as before (default id "cb")', () => {
    expect(FORM_SRC).toMatch(/id = 'cb'/);
    expect(FORM_SRC).toContain('form: `${id}-form`');
  });
});

describe('pages that render CallbackForm give each block its own id', () => {
  const pages = [
    'src/pages/conex-boxes-for-sale/index.astro',
    'src/pages/rent-to-own/index.astro',
    'src/pages/locations/[state]/index.astro',
    'src/pages/locations/[state]/[citySlug].astro',
    // Extra clicks release (2026-12-13).
    'src/components/home/CtaSection.astro',
    'src/pages/for/homeowners/index.astro',
    'src/pages/for/contractors/index.astro',
    'src/pages/for/farmers/index.astro',
    'src/pages/for/businesses/index.astro',
    'src/pages/shipping-containers-for-sale/index.astro',
    'src/pages/cost/index.astro',
  ];
  for (const rel of pages) {
    it(rel, () => {
      const src = readFileSync(join(ROOT, rel), 'utf8');
      const uses = src.match(/<CallbackForm[\s\S]*?\/>/g) ?? [];
      expect(uses.length).toBeGreaterThan(0);
      for (const use of uses) expect(use).toMatch(/\sid="[a-z-]+"/);
    });
  }
});

// Extra clicks release (2026-12-13). Each new placement names itself, so the seller email's
// "Form:" line tells Doug where the lead came from. The slugs must be distinct and must pass the
// component's own shape check (lowercase, digits, hyphens, 40 characters at most).
describe('new placements pass a distinct lead source', () => {
  const placements: Record<string, string> = {
    'src/components/home/CtaSection.astro': 'home-cta',
    'src/pages/locations/[state]/[citySlug].astro': 'city-page',
    'src/pages/for/homeowners/index.astro': 'for-homeowners',
    'src/pages/for/contractors/index.astro': 'for-contractors',
    'src/pages/for/farmers/index.astro': 'for-farmers',
    'src/pages/for/businesses/index.astro': 'for-businesses',
    'src/pages/shipping-containers-for-sale/index.astro': 'forsale-hub',
    'src/pages/cost/index.astro': 'cost-page',
  };
  it('uses each slug once', () => {
    const slugs = Object.values(placements);
    expect(new Set(slugs).size).toBe(slugs.length);
  });
  for (const [rel, slug] of Object.entries(placements)) {
    it(`${rel} sends source "${slug}"`, () => {
      expect(slug).toMatch(/^[a-z0-9-]{1,40}$/);
      const src = readFileSync(join(ROOT, rel), 'utf8');
      const uses = src.match(/<CallbackForm[\s\S]*?\/>/g) ?? [];
      expect(uses.length).toBeGreaterThan(0);
      for (const use of uses) expect(use).toContain(`source="${slug}"`);
    });
  }
});

// The ZIP callout under a city price jumps to the callback form at the foot of the same page, and
// that form renders unconditionally, so the jump has a target on every city page.
describe('city ZIP callout jumps to the callback form', () => {
  const src = readFileSync(join(ROOT, 'src/pages/locations/[state]/[citySlug].astro'), 'utf8');
  it('links #talk-to-doug from inside the callout', () => {
    const start = src.indexOf('class="zip-callout"');
    expect(start).toBeGreaterThan(0);
    const callout = src.slice(start, src.indexOf('</section>', start));
    expect(callout).toContain('href="#talk-to-doug"');
  });
  it('renders the target section outside every conditional', () => {
    const target = src.indexOf('id="talk-to-doug"');
    expect(target).toBeGreaterThan(0);
    const before = src.slice(src.lastIndexOf('\n  <section', target), target);
    expect(before).toContain('<section class="cta-section local_cta"');
    expect(src.slice(target, src.indexOf('</BaseLayout>'))).toContain('<CallbackForm');
  });
});

// The floating sidebar's main button goes to /price/ (one hop to the inline callback there), not
// to the size guide (three hops). The guide and /quote/ stay as secondary links.
describe('floating sidebar main button', () => {
  const src = readFileSync(join(ROOT, 'src/components/FloatingSidebar.astro'), 'utf8');
  it('sends the primary button to /price/', () => {
    const primary = src.slice(src.indexOf('class="sbf-primary"'), src.indexOf('class="sbf-or"'));
    expect(primary).toMatch(/<a class="sbf-btn" href="\/price\/"/);
  });
  it('keeps the size guide and /quote/ as secondary links', () => {
    const secondary = src.slice(src.indexOf('class="sbf-secondary"'), src.indexOf('</aside>'));
    expect(secondary).toContain('href="/size/"');
    expect(secondary).toContain('href="/quote/"');
  });
});

// Review fix (2026-12-13): the city form must not send the metro centroid ZIP as delivery_zip. The
// seller email prints that as the lead's ZIP, and it is not the caller's. The ZIP stays only inside
// the price summary, which names it the metro center.
describe('city callback form sends no metro ZIP as the lead ZIP', () => {
  const src = readFileSync(join(ROOT, 'src/pages/locations/[state]/[citySlug].astro'), 'utf8');
  it('passes no zip prop to CallbackForm', () => {
    const uses = src.match(/<CallbackForm[\s\S]*?\/>/g) ?? [];
    expect(uses.length).toBeGreaterThan(0);
    for (const use of uses) expect(use).not.toMatch(/\szip=/);
  });
  it('keeps the metro ZIP labelled inside the price summary', () => {
    expect(src).toContain('priced from metro center ZIP ${priceZip}');
  });
});

// Review fix (2026-12-13): the homepage CTA already has its own h2 ("Ready? Let's talk."), so its
// CallbackForm drops the block's default "Get Your Price" h2 rather than stacking a second one.
describe('homepage callback form does not stack a second heading', () => {
  it('passes showHeading={false}, and the component honours it', () => {
    const cta = readFileSync(join(ROOT, 'src/components/home/CtaSection.astro'), 'utf8');
    expect(cta).toMatch(/<CallbackForm[^>]*showHeading=\{false\}/);
    expect(FORM_SRC).toContain('{showHeading && <h2 class="section-title">{title}</h2>}');
    expect(FORM_SRC).toContain('showHeading = true');
  });
});

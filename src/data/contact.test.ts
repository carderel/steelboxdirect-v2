import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PHONE_E164, PHONE_DISPLAY, PHONE_TEL_HREF } from './contact';
import { formatUsPhone } from '../lib/phone';
import { globalNodes } from '../lib/schema/entities';

const ROOT = join(import.meta.dirname, '..', '..');
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8');

describe('site phone number has one source', () => {
  it('display form is the formatted E.164 number', () => {
    expect(formatUsPhone(PHONE_E164)).toBe(PHONE_DISPLAY);
    expect(PHONE_TEL_HREF).toBe(`tel:${PHONE_E164}`);
  });

  it('matches the telephone in the sitewide schema', () => {
    const phones = JSON.stringify(globalNodes()).match(/"telephone":"([^"]+)"/g) ?? [];
    expect(phones.length).toBeGreaterThan(0);
    for (const p of phones) expect(p).toBe(`"telephone":"${PHONE_E164}"`);
  });

  it('matches the footer and the nav call button', () => {
    for (const f of ['src/components/SiteFooter.astro', 'src/components/SiteNav.astro']) {
      const src = read(f);
      expect(src, f).toContain(`href="${PHONE_TEL_HREF}"`);
      expect(src, f).toContain(PHONE_DISPLAY);
    }
  });
});

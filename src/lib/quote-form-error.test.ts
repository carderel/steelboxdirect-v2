/**
 * F4: QUOTE FORM ERROR MESSAGES (2026-12-11)
 * ==========================================
 *
 * The quote form used alert() for every failure, and a generic "Something went wrong" for anything
 * but a 400. It now shows an inline role="alert" box above the submit button:
 *   - 400: the server's message, and focus on the field it names (missing/invalid field, or phone);
 *   - 429: the rate-limit message (it carries the phone number);
 *   - anything else, or a network failure: "That did not go through. Call <phone> or try again."
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { quoteErrorFor, QUOTE_FALLBACK_ERROR } from './quote-form-error';
import { PHONE_ERROR_MESSAGE } from './phone';
import { PHONE_DISPLAY } from '../data/contact';

const ROOT = join(import.meta.dirname, '..', '..');
const PAGE = readFileSync(join(ROOT, 'src', 'pages', 'quote', 'index.astro'), 'utf8');

describe('quoteErrorFor', () => {
  it('the fallback names the phone number from src/data/contact.ts, with no dashes', () => {
    expect(QUOTE_FALLBACK_ERROR).toBe(`That did not go through. Call ${PHONE_DISPLAY} or try again.`);
    for (const code of [0x2013, 0x2014]) expect(QUOTE_FALLBACK_ERROR).not.toContain(String.fromCharCode(code));
  });

  it.each([
    ['Missing required field: primary_use', 'primary_use'],
    ['Invalid field: delivery_zip', 'delivery_zip'],
    [PHONE_ERROR_MESSAGE, 'phone'],
    ['Invalid request body', null],
  ])('400 %j shows the server message and focuses %s', (error, field) => {
    expect(quoteErrorFor(400, { error })).toEqual({ message: error, field });
  });

  it('a field name that is not a plain identifier is never used as a focus target', () => {
    expect(quoteErrorFor(400, { error: 'Missing required field: a"]b' }).field).toBeNull();
  });

  it('429 shows the server message, no focus', () => {
    const error = `Too many requests from this connection. Please call ${PHONE_DISPLAY} or try again in a few minutes.`;
    expect(quoteErrorFor(429, { error })).toEqual({ message: error, field: null });
  });

  it.each([
    [500, { error: 'Internal server error' }],
    [400, {}],
    [400, { error: 5 }],
    [429, null],
    [502, null],
    [null, null],
  ])('status %s body %j falls back', (status, body) => {
    expect(quoteErrorFor(status as number | null, body)).toEqual({ message: QUOTE_FALLBACK_ERROR, field: null });
  });
});

describe('the quote form markup and script', () => {
  it('has no alert() calls left', () => {
    expect(PAGE).not.toMatch(/\balert\(/);
  });

  it('has an inline role="alert" box, hidden by default, directly above the submit button', () => {
    expect(PAGE).toContain('<div id="quote-error" class="quote_error" role="alert" hidden></div>');
    const box = PAGE.indexOf('id="quote-error"');
    const button = PAGE.indexOf('<button type="submit" class="btn quote_submit_btn">');
    expect(box).toBeGreaterThan(-1);
    expect(box).toBeLessThan(button);
    expect(PAGE.slice(box, button)).not.toContain('<input');
  });

  it('uses quoteErrorFor for both server errors and network failures, and hides the box on resubmit', () => {
    expect(PAGE).toContain("import { quoteErrorFor } from '../../lib/quote-form-error';");
    expect(PAGE.match(/quoteErrorFor\(/g)?.length).toBe(2);
    expect(PAGE).toMatch(/hideQuoteError\(\);/);
  });

  it('styles the box like CallbackForm .cb-error', () => {
    expect(PAGE).toMatch(/\.quote_error \{[^}]*border-left: 4px solid var\(--ink\);[^}]*background: var\(--cream\);/);
  });
});

/**
 * What the quote form shows when a submit fails (F4, 2026-12-11). Pure, so it is unit tested and
 * shared by the page script for both server errors and network failures.
 *   - 400 with a message: the server's own words, plus the field to focus when it names one
 *     ("Missing required field: X", "Invalid field: X", or the phone message);
 *   - 429 with a message: the rate-limit text, which already carries the phone number;
 *   - anything else (other statuses, no message, network failure): the fallback with the phone.
 */
import { PHONE_ERROR_MESSAGE } from './phone';
import { PHONE_DISPLAY } from '../data/contact';

export const QUOTE_FALLBACK_ERROR = `That did not go through. Call ${PHONE_DISPLAY} or try again.`;

export interface QuoteError {
  message: string;
  /** The form field (its name and id) to focus, or null. */
  field: string | null;
}

/** status null = the request never completed (network failure). */
export function quoteErrorFor(status: number | null, body: unknown): QuoteError {
  const error = (body as { error?: unknown } | null | undefined)?.error;
  if ((status === 400 || status === 429) && typeof error === 'string' && error.trim()) {
    if (status === 429) return { message: error, field: null };
    if (error === PHONE_ERROR_MESSAGE) return { message: error, field: 'phone' };
    const named = /^(?:Missing required field|Invalid field): ([a-z_0-9]+)$/i.exec(error);
    return { message: error, field: named ? named[1] : null };
  }
  return { message: QUOTE_FALLBACK_ERROR, field: null };
}

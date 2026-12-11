/**
 * The site's phone number, for code that prints it in text: API error messages and form error
 * copy. Added 2026-12-11 (lead-path fixes F3/F4) so those messages read it from one place instead
 * of a hand-typed copy. src/data/contact.test.ts pins it to the number already published in the
 * LocalBusiness/Organization schema (src/lib/schema/entities.ts), the footer and the nav, so a
 * change to one without the others fails the build.
 */
export const PHONE_E164 = '+15135462543';
/** As shown on the site: "(513) 546-2543". */
export const PHONE_DISPLAY = '(513) 546-2543';
export const PHONE_TEL_HREF = `tel:${PHONE_E164}`;

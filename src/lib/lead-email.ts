/**
 * Shared by the admin "Email lead" panel (browser) and /api/admin/send-lead-email (server).
 * Pure functions only: no Supabase, no Resend, no env, so both sides and the tests can import it.
 */

export const LEAD_EMAIL_SUBJECT_MAX = 200;
export const LEAD_EMAIL_BODY_MAX = 10000;

export const LEAD_EMAIL_DEFAULT_SUBJECT = 'Your shipping container quote from Steel Box Direct';

export type LeadEmailStatus = 'sent' | 'failed' | 'dry_run';

export interface LeadEmailRow {
  id: string;
  lead_id: string;
  sent_by: string | null;
  sent_by_email: string | null;
  to_email: string;
  subject: string;
  body: string;
  resend_id: string | null;
  status: LeadEmailStatus;
  error: string | null;
  created_at: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID.test(value);
}

export type ValidationResult =
  | { ok: true; leadId: string; subject: string; body: string }
  | { ok: false; error: string };

/**
 * The request may carry ONLY leadId, subject and body. Any other key (a "to", "cc", "from",
 * "reply_to") is rejected outright rather than ignored, so a client can never believe it chose the
 * recipient. The recipient is always read from leads.email by the server.
 */
export function validateLeadEmailRequest(input: unknown): ValidationResult {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, error: 'Request body must be a JSON object.' };
  }
  const allowed = new Set(['leadId', 'subject', 'body']);
  const extra = Object.keys(input).filter((k) => !allowed.has(k));
  if (extra.length) {
    return { ok: false, error: `Unexpected field(s): ${extra.join(', ')}. Only leadId, subject and body are accepted.` };
  }
  const { leadId, subject, body } = input as Record<string, unknown>;
  if (!isUuid(leadId)) return { ok: false, error: 'leadId must be a lead UUID.' };
  if (typeof subject !== 'string' || !subject.trim()) return { ok: false, error: 'Subject is required.' };
  if (typeof body !== 'string' || !body.trim()) return { ok: false, error: 'Message is required.' };
  const cleanSubject = subject.trim();
  // A line break in a subject is a header-injection shape; there is no legitimate reason for one.
  if (/[\r\n]/.test(cleanSubject)) return { ok: false, error: 'Subject must be a single line.' };
  if (cleanSubject.length > LEAD_EMAIL_SUBJECT_MAX) {
    return { ok: false, error: `Subject is too long (max ${LEAD_EMAIL_SUBJECT_MAX} characters).` };
  }
  if (body.length > LEAD_EMAIL_BODY_MAX) {
    return { ok: false, error: `Message is too long (max ${LEAD_EMAIL_BODY_MAX} characters).` };
  }
  return { ok: true, leadId, subject: cleanSubject, body };
}

const SIZE_PHRASES: Record<string, string> = {
  '20ft': 'a 20ft Standard container',
  '40ft': 'a 40ft Standard container',
  '40ft_hc': 'a 40ft High Cube container',
};

export function firstName(fullName: string | null | undefined): string {
  const first = (fullName || '').trim().split(/\s+/)[0];
  return first || 'there';
}

/**
 * The prefilled draft. Deliberately plain: no price, no delivery date, no availability promise.
 * The admin edits it before sending.
 */
export function defaultLeadEmailBody(lead: { name?: string | null; size_preference?: string | null; delivery_zip?: string | null; quantity?: string | null }): string {
  // A multi-container order (any quantity but 1, current or legacy bucket) is not "a 20ft
  // container": size_preference is only container 1's size, so the draft stays generic.
  const multi = !!lead.quantity && lead.quantity !== '1';
  const what = multi ? 'shipping containers' : SIZE_PHRASES[lead.size_preference || ''] || 'a shipping container';
  const where = lead.delivery_zip ? ` for ZIP ${lead.delivery_zip}` : '';
  return `Hi ${firstName(lead.name)},\n\nThanks for your request for ${what}${where}. I'm following up to help with your quote.\n\nReply to this email with any questions, or let me know a good time to call.\n\nThanks,\nSteel Box Direct`;
}

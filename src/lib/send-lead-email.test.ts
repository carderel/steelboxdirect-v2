/**
 * ADMIN "EMAIL LEAD" ENDPOINT GUARD
 * =================================
 *
 * /api/admin/send-lead-email must not be an open relay. These tests mock Supabase and Resend and
 * pin: no or bad session is a 401 before anything else runs; a viewer or a user with no admin_users
 * row is a 403; the body may carry only leadId,
 * subject and body (a "to" is a 400); the recipient is leads.email from the DB; length and empty
 * checks; an unknown lead is a 404; reply_to is SELLER_EMAIL; EMAIL_DRY_RUN skips Resend and logs
 * dry_run; a Resend error or throw logs a failed row and returns 502.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  validateLeadEmailRequest,
  defaultLeadEmailBody,
  firstName,
  LEAD_EMAIL_SUBJECT_MAX,
  LEAD_EMAIL_BODY_MAX,
} from './lead-email';

const getUserMock = vi.fn();
const leadLookupMock = vi.fn();
const leadEqMock = vi.fn();
const insertMock = vi.fn();
const sendMock = vi.fn();
const roleLookupMock = vi.fn();

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    auth: { getUser: getUserMock },
    from: (table: string) => {
      if (table === 'leads') {
        return {
          select: () => ({
            eq: (col: string, val: string) => {
              leadEqMock(col, val);
              return { maybeSingle: leadLookupMock };
            },
          }),
        };
      }
      if (table === 'admin_users') {
        return {
          select: () => ({
            eq: (_col: string, val: string) => ({ maybeSingle: () => roleLookupMock(val) }),
          }),
        };
      }
      if (table === 'lead_emails') {
        return {
          insert: (row: object) => {
            insertMock(row);
            return { select: () => ({ single: async () => ({ data: { id: 'row-1', ...row }, error: null }) }) };
          },
        };
      }
      throw new Error(`unexpected table ${table}`);
    },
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

const { POST, dryRunActive } = await import('../pages/api/admin/send-lead-email');

const LEAD_ID = '409aa5f1-1112-47c7-b848-ca040d06145a';
const DB_EMAIL = 'buyer-from-db@example.com';

async function call(body: unknown, auth: string | null = 'Bearer good-token') {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (auth) headers.Authorization = auth;
  const res = await POST({
    request: new Request('http://localhost/api/admin/send-lead-email', {
      method: 'POST',
      headers,
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
    locals: {},
  } as any);
  return { status: res.status, json: await res.json() };
}

const good = { leadId: LEAD_ID, subject: 'Your quote', body: 'Hi there' };

beforeEach(() => {
  delete process.env.EMAIL_DRY_RUN;
  getUserMock.mockReset().mockImplementation(async (token: string) =>
    token === 'good-token'
      ? { data: { user: { id: 'admin-uuid', email: 'admin@example.com' } }, error: null }
      : { data: { user: null }, error: { message: 'invalid JWT' } },
  );
  leadEqMock.mockReset();
  leadLookupMock.mockReset().mockResolvedValue({ data: { id: LEAD_ID, email: DB_EMAIL }, error: null });
  insertMock.mockReset();
  roleLookupMock.mockReset().mockResolvedValue({ data: { role: 'owner' }, error: null });
  sendMock.mockReset().mockResolvedValue({ data: { id: 'resend-123' }, error: null });
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => {
  delete process.env.EMAIL_DRY_RUN;
});

describe('send-lead-email auth', () => {
  it('401 with no Authorization header, and never looks up or sends', async () => {
    const r = await call(good, null);
    expect(r.status).toBe(401);
    expect(getUserMock).not.toHaveBeenCalled();
    expect(leadLookupMock).not.toHaveBeenCalled();
    expect(sendMock).not.toHaveBeenCalled();
    expect(insertMock).not.toHaveBeenCalled();
  });

  it('401 with a token Supabase rejects', async () => {
    const r = await call(good, 'Bearer forged');
    expect(r.status).toBe(401);
    expect(getUserMock).toHaveBeenCalledWith('forged');
    expect(sendMock).not.toHaveBeenCalled();
  });

  it('401 when getUser throws', async () => {
    getUserMock.mockRejectedValue(new Error('network'));
    expect((await call(good)).status).toBe(401);
  });

  it('401 for a non-Bearer scheme', async () => {
    expect((await call(good, 'Basic Zm9vOmJhcg==')).status).toBe(401);
  });
});

describe('send-lead-email access level', () => {
  it.each(['owner', 'sales'])('%s may send', async (role) => {
    roleLookupMock.mockResolvedValue({ data: { role }, error: null });
    const r = await call(good);
    expect(r.status).toBe(200);
    expect(roleLookupMock).toHaveBeenCalledWith('admin-uuid');
    expect(sendMock).toHaveBeenCalledTimes(1);
  });

  it('403 for a viewer, before the body is read: no lookup, no send, no history row', async () => {
    roleLookupMock.mockResolvedValue({ data: { role: 'viewer' }, error: null });
    const r = await call(good);
    expect(r.status).toBe(403);
    expect(r.json.error).toMatch(/viewer/);
    expect(leadLookupMock).not.toHaveBeenCalled();
    expect(sendMock).not.toHaveBeenCalled();
    expect(insertMock).not.toHaveBeenCalled();
  });

  it('403 for a signed-in user with no admin_users row', async () => {
    roleLookupMock.mockResolvedValue({ data: null, error: null });
    const r = await call(good);
    expect(r.status).toBe(403);
    expect(r.json.error).toMatch(/no access level/);
    expect(sendMock).not.toHaveBeenCalled();
    expect(insertMock).not.toHaveBeenCalled();
  });

  it('403 for an unknown role string', async () => {
    roleLookupMock.mockResolvedValue({ data: { role: 'admin' }, error: null });
    expect((await call(good)).status).toBe(403);
    expect(sendMock).not.toHaveBeenCalled();
  });

  it('500 when the role lookup errors, nothing sent', async () => {
    roleLookupMock.mockResolvedValue({ data: null, error: { message: 'boom' } });
    expect((await call(good)).status).toBe(500);
    expect(sendMock).not.toHaveBeenCalled();
  });
});

describe('send-lead-email validation', () => {
  it('400 on invalid JSON', async () => {
    expect((await call('{not json')).status).toBe(400);
  });

  it('400 when the client tries to choose the recipient', async () => {
    const r = await call({ ...good, to: 'victim@example.com' });
    expect(r.status).toBe(400);
    expect(r.json.error).toMatch(/to/);
    expect(sendMock).not.toHaveBeenCalled();
  });

  it.each([
    [{ ...good, leadId: 'not-a-uuid' }, /leadId/],
    [{ ...good, subject: '   ' }, /Subject is required/],
    [{ ...good, body: '' }, /Message is required/],
    [{ ...good, subject: 'x'.repeat(LEAD_EMAIL_SUBJECT_MAX + 1) }, /too long/],
    [{ ...good, body: 'x'.repeat(LEAD_EMAIL_BODY_MAX + 1) }, /too long/],
    [{ ...good, subject: 'Hi\r\nBcc: x@example.com' }, /single line/],
  ])('400 for %#', async (body, msg) => {
    const r = await call(body);
    expect(r.status).toBe(400);
    expect(r.json.error).toMatch(msg);
    expect(sendMock).not.toHaveBeenCalled();
    expect(insertMock).not.toHaveBeenCalled();
  });

  it('accepts exactly the max lengths', () => {
    const v = validateLeadEmailRequest({ ...good, subject: 'x'.repeat(LEAD_EMAIL_SUBJECT_MAX), body: 'y'.repeat(LEAD_EMAIL_BODY_MAX) });
    expect(v.ok).toBe(true);
  });
});

describe('send-lead-email lead lookup and send', () => {
  it('404 when the lead does not exist, nothing sent or logged', async () => {
    leadLookupMock.mockResolvedValue({ data: null, error: null });
    const r = await call(good);
    expect(r.status).toBe(404);
    expect(sendMock).not.toHaveBeenCalled();
    expect(insertMock).not.toHaveBeenCalled();
  });

  it('sends to the address from the DB, from noreply, reply_to SELLER_EMAIL, and logs a sent row', async () => {
    const r = await call(good);
    expect(r.status).toBe(200);
    expect(r.json.status).toBe('sent');
    expect(leadEqMock).toHaveBeenCalledWith('id', LEAD_ID);
    expect(sendMock).toHaveBeenCalledTimes(1);
    const msg = sendMock.mock.calls[0][0];
    expect(msg.to).toBe(DB_EMAIL);
    expect(msg.from).toBe('Steel Box Direct <noreply@steelboxdirect.com>');
    expect(msg.reply_to).toEqual(['doug@example.com']);
    expect(msg.subject).toBe('Your quote');
    expect(msg.text).toBe('Hi there');
    expect(insertMock).toHaveBeenCalledWith(expect.objectContaining({
      lead_id: LEAD_ID,
      sent_by: 'admin-uuid',
      sent_by_email: 'admin@example.com',
      to_email: DB_EMAIL,
      status: 'sent',
      resend_id: 'resend-123',
      error: null,
    }));
  });

  it('dry run: no Resend call, logs dry_run with resend_id dry-run', async () => {
    process.env.EMAIL_DRY_RUN = 'true';
    const r = await call(good);
    expect(r.status).toBe(200);
    expect(r.json.status).toBe('dry_run');
    expect(sendMock).not.toHaveBeenCalled();
    expect(insertMock).toHaveBeenCalledWith(expect.objectContaining({ status: 'dry_run', resend_id: 'dry-run', to_email: DB_EMAIL }));
  });

  it('dry run is honoured only in a dev build', () => {
    expect(dryRunActive(true, true)).toBe(true);
    expect(dryRunActive(true, false)).toBe(false);
    expect(dryRunActive(false, true)).toBe(false);
  });

  it('Resend error: logs a failed row with the error and returns 502', async () => {
    sendMock.mockResolvedValue({ data: null, error: { message: 'API key is invalid', name: 'validation_error' } });
    const r = await call(good);
    expect(r.status).toBe(502);
    expect(r.json.status).toBe('failed');
    expect(insertMock).toHaveBeenCalledWith(expect.objectContaining({ status: 'failed', error: 'API key is invalid', resend_id: null }));
  });

  it('Resend throw: logs a failed row and returns 502', async () => {
    sendMock.mockRejectedValue(new Error('fetch failed'));
    const r = await call(good);
    expect(r.status).toBe(502);
    expect(insertMock).toHaveBeenCalledWith(expect.objectContaining({ status: 'failed', error: 'fetch failed' }));
  });

  it('422 when the lead row has no usable email', async () => {
    leadLookupMock.mockResolvedValue({ data: { id: LEAD_ID, email: '' }, error: null });
    expect((await call(good)).status).toBe(422);
    expect(sendMock).not.toHaveBeenCalled();
  });
});

describe('lead email draft', () => {
  it('uses the first name, size and ZIP, and has no price or promise', () => {
    const body = defaultLeadEmailBody({ name: 'Jane Q Buyer', size_preference: '40ft_hc', delivery_zip: '45202' });
    expect(body).toMatch(/^Hi Jane,/);
    expect(body).toContain('a 40ft High Cube container for ZIP 45202');
    expect(body).not.toMatch(/\$|\bprice\b|guarantee|deliver(y|ed)? (by|within)/i);
  });

  it('degrades for not_sure size and a blank name', () => {
    expect(defaultLeadEmailBody({ name: '', size_preference: 'not_sure', delivery_zip: null })).toMatch(/^Hi there,[\s\S]*a shipping container\./);
    expect(firstName('  ')).toBe('there');
  });
});

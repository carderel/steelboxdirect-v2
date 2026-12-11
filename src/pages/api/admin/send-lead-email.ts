import type { APIRoute } from 'astro';
import { createClient } from '@supabase/supabase-js';
import { Resend } from 'resend';
import { validateLeadEmailRequest, type LeadEmailStatus } from '../../../lib/lead-email';
import { authorizeAdmin } from '../../../lib/admin-auth';

/**
 * POST /api/admin/send-lead-email  { leadId, subject, body }
 *
 * The admin dashboard's "Email lead" button. Not an open relay:
 *  - the caller must present a valid Supabase access token (Authorization: Bearer ...), checked
 *    server side with auth.getUser on the service client; anything else is a 401;
 *  - the caller's admin_users level must be owner or sales; viewer or no level is a 403;
 *  - the recipient is NEVER taken from the request. It is read from leads.email for leadId, and any
 *    extra field in the body (to, cc, from, reply_to...) is a 400;
 *  - From is the same address the buyer confirmations use; Reply-To is SELLER_EMAIL, so a buyer's
 *    reply lands in Doug's inbox, not in noreply@.
 * Every attempt that reaches the send step is written to lead_emails (sent / failed / dry_run).
 *
 * EMAIL_DRY_RUN=true skips Resend and records status 'dry_run'. It is honoured ONLY when
 * import.meta.env.DEV is true (astro dev, vitest). A production build compiles DEV to false, so the
 * flag cannot switch real sending off in production even if someone sets it there.
 */

export const prerender = false;

const FROM_ADDRESS = 'Steel Box Direct <noreply@steelboxdirect.com>';

type Env = Record<string, string | undefined>;

function runtimeEnv(locals: unknown): Env {
  return ((locals as { runtime?: { env?: Env } } | undefined)?.runtime?.env) || {};
}

function processEnv(): Env {
  return typeof process !== 'undefined' && process.env ? (process.env as Env) : {};
}

// Static import.meta.env.X reads on purpose: Vite only inlines static member access at build time.
function readConfig(locals: unknown) {
  const rt = runtimeEnv(locals);
  const pe = processEnv();
  return {
    supabaseUrl: import.meta.env.PUBLIC_SUPABASE_URL || import.meta.env.SUPABASE_URL || rt.PUBLIC_SUPABASE_URL || rt.SUPABASE_URL || pe.SUPABASE_URL,
    serviceKey: import.meta.env.SUPABASE_SERVICE_ROLE_KEY || rt.SUPABASE_SERVICE_ROLE_KEY || pe.SUPABASE_SERVICE_ROLE_KEY,
    resendKey: import.meta.env.RESEND_API_KEY || rt.RESEND_API_KEY || pe.RESEND_API_KEY,
    sellerEmail: (import.meta.env.SELLER_EMAIL || rt.SELLER_EMAIL || pe.SELLER_EMAIL || '') as string,
    dryRunFlag: String(import.meta.env.EMAIL_DRY_RUN || pe.EMAIL_DRY_RUN || '').trim().toLowerCase() === 'true',
  };
}

export function dryRunActive(flag: boolean, isDev: boolean): boolean {
  return flag && isDev;
}

function json(status: number, payload: object): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

export const POST: APIRoute = async ({ request, locals }) => {
  const cfg = readConfig(locals);
  if (!cfg.supabaseUrl || !cfg.serviceKey) {
    console.error('send-lead-email: Supabase env missing', { hasUrl: !!cfg.supabaseUrl, hasKey: !!cfg.serviceKey });
    return json(500, { error: 'Server is not configured for sending.' });
  }
  const supabase = createClient(cfg.supabaseUrl, cfg.serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // 1) Auth first, before the body is even parsed. Only owner and sales may email a lead; a viewer
  //    or a signed-in user with no admin_users row is a 403.
  const auth = await authorizeAdmin(request, supabase, ['owner', 'sales'], 'send-lead-email');
  if (!auth.ok) return auth.response;
  const user = auth.caller;

  // 2) Body: leadId, subject, body and nothing else.
  let input: unknown;
  try {
    input = JSON.parse(await request.text());
  } catch {
    return json(400, { error: 'Invalid JSON body.' });
  }
  const v = validateLeadEmailRequest(input);
  if (!v.ok) return json(400, { error: v.error });

  // 3) Recipient comes from the database, never from the client.
  const { data: lead, error: leadError } = await supabase
    .from('leads')
    .select('id, email')
    .eq('id', v.leadId)
    .maybeSingle();
  if (leadError) {
    console.error('send-lead-email: lead lookup failed', leadError.message);
    return json(500, { error: 'Could not look up the lead.' });
  }
  if (!lead) return json(404, { error: 'Lead not found.' });
  const to = String(lead.email || '').trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return json(422, { error: 'This lead has no valid email address.' });

  const replyTo = cfg.sellerEmail.split(',').map((e) => e.trim()).filter(Boolean);
  const dryRun = dryRunActive(cfg.dryRunFlag, import.meta.env.DEV === true);
  if (cfg.dryRunFlag && !dryRun) {
    console.error('🚨 EMAIL_DRY_RUN is set in a production build. It is ignored here: lead emails send for real.');
  }

  // 4) Send (or dry run).
  let status: LeadEmailStatus;
  let resendId: string | null = null;
  let sendError: string | null = null;
  if (dryRun) {
    status = 'dry_run';
    resendId = 'dry-run';
  } else if (!cfg.resendKey || replyTo.length === 0 || replyTo.includes('seller@example.com')) {
    // Without SELLER_EMAIL a buyer's reply would go to noreply@ and be lost. Refuse instead.
    status = 'failed';
    sendError = !cfg.resendKey ? 'RESEND_API_KEY is not set.' : 'SELLER_EMAIL is not set, so replies would be lost.';
  } else {
    try {
      const resend = new Resend(cfg.resendKey);
      const { data, error } = await resend.emails.send({
        from: FROM_ADDRESS,
        to,
        reply_to: replyTo,
        subject: v.subject,
        text: v.body,
      });
      if (error) {
        status = 'failed';
        sendError = error.message || String(error);
      } else {
        status = 'sent';
        resendId = data?.id || null;
      }
    } catch (e) {
      status = 'failed';
      sendError = (e as Error)?.message || String(e);
    }
  }

  // 5) Log the attempt. A failed log never turns a delivered email into an error for the admin.
  const { data: row, error: logError } = await supabase
    .from('lead_emails')
    .insert({
      lead_id: v.leadId,
      sent_by: user.id,
      sent_by_email: user.email || null,
      to_email: to,
      subject: v.subject,
      body: v.body,
      resend_id: resendId,
      status,
      error: sendError,
    })
    .select()
    .single();
  if (logError) console.error(`send-lead-email: history insert failed for lead ${v.leadId}:`, logError.message);
  // leadId is a UUID, not PII (HS-DATA-001).
  console.log(`send-lead-email: lead ${v.leadId} status=${status}`);

  if (status === 'failed') {
    return json(502, { error: `Email was not sent: ${sendError}`, status, email: row || null, logged: !logError });
  }
  return json(200, { success: true, status, resendId, email: row || null, logged: !logError });
};

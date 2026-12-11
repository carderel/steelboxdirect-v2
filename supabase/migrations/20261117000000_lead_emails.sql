-- ============================================================================
-- lead_emails: every email the admin sends a lead from /admin/dashboard
-- ============================================================================
--
-- Written ONLY by src/pages/api/admin/send-lead-email.ts with the service role key, after it has
-- verified the caller's Supabase session. The browser (publishable key + admin session) may only
-- READ it, to show the "Sent emails" history under a lead.
--
-- status:
--   sent     Resend accepted the message (resend_id is the Resend email id)
--   failed   Resend rejected it or threw (error holds the reason)
--   dry_run  EMAIL_DRY_RUN=true in a dev server; nothing left the machine (resend_id 'dry-run')
--
-- The leads table, its immutability trigger and lead_status_history are not touched.
-- ============================================================================

CREATE TABLE IF NOT EXISTS lead_emails (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_id UUID NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  sent_by UUID,                -- auth.users id of the admin who pressed Send (no FK: a deleted
                               -- admin must not delete or block the audit trail)
  sent_by_email TEXT,
  to_email TEXT NOT NULL,      -- the address actually used, copied from leads.email at send time
  subject TEXT NOT NULL CHECK (char_length(subject) BETWEEN 1 AND 200),
  body TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 10000),
  resend_id TEXT,
  status TEXT NOT NULL CHECK (status IN ('sent', 'failed', 'dry_run')),
  error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_lead_emails_lead_id_created_at ON lead_emails(lead_id, created_at DESC);

ALTER TABLE lead_emails ENABLE ROW LEVEL SECURITY;

-- Admins (signups are OFF, so authenticated = the admin) can read the history. No insert, update
-- or delete policy for authenticated: the endpoint is the only writer, so the log cannot be edited
-- from the browser.
DROP POLICY IF EXISTS "Admins read lead emails" ON lead_emails;
CREATE POLICY "Admins read lead emails" ON lead_emails FOR SELECT TO authenticated USING (true);

-- The service role bypasses RLS anyway; the policy mirrors the leads table and states the intent.
DROP POLICY IF EXISTS "Service role full access on lead emails" ON lead_emails;
CREATE POLICY "Service role full access on lead emails" ON lead_emails FOR ALL TO service_role
  USING (true) WITH CHECK (true);

-- Grants, belt and braces (see the 2026-09-21 addendum, FIX 5). anon gets nothing at all: no
-- keep-alive or public code reads this table.
REVOKE ALL ON lead_emails FROM anon;
REVOKE ALL ON lead_emails FROM authenticated;
GRANT SELECT ON lead_emails TO authenticated;
GRANT ALL ON lead_emails TO service_role;

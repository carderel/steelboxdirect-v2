-- ============================================================================
-- admin_users: role-based access for the lead CRM (owner / sales / viewer)
-- ============================================================================
--
-- Owner-approved spec (2026-11-18):
--   owner   everything; adds/removes users and sets levels; the ONLY level that may delete leads.
--   sales   reads all leads, reports and email history; updates leads (status, notes, lost reason,
--           sale amount); sends lead emails; saves reports. Cannot manage users or delete leads.
--   viewer  read-only on leads (full contact info), reports and email history. No edits, no emails,
--           no saved-report writes.
--
-- An authenticated user with NO admin_users row gets NOTHING. Before this migration every
-- authenticated user could read and edit every lead (policy "Master Admin leads access",
-- FOR ALL TO authenticated USING (true)), which is why cloud signups had to be off. They still
-- should be off, but a stray signup is now harmless.
--
-- Who writes admin_users: only the service role, i.e. the owner-only endpoints under
-- src/pages/api/admin/users*.ts (they verify the caller is an owner server side) and
-- scripts/supabase-create-admin.mjs. authenticated gets SELECT only, so nobody can change their
-- own level from the browser.
--
-- lead_emails stays service-role-write-only: the send endpoint (src/pages/api/admin/send-lead-email.ts)
-- checks the caller is owner or sales and writes the row itself, so the history cannot be forged
-- from the browser by any level.
--
-- NOT changed: anon's SELECT grant on leads (the keep-alive ping needs it; RLS still returns []),
-- the immutability trigger (prevent_immutable_update), the status-history trigger, the service-role
-- policies.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.admin_users (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('owner', 'sales', 'viewer')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.admin_users ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------------------
-- current_role_level(): the caller's level, or NULL when they have no row (or are anon).
-- SECURITY DEFINER so policies on other tables can read admin_users without recursing into
-- admin_users' own RLS. search_path pinned to '' and every name schema-qualified.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.current_role_level()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT au.role FROM public.admin_users au WHERE au.user_id = auth.uid();
$$;

REVOKE ALL ON FUNCTION public.current_role_level() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.current_role_level() FROM anon;
GRANT EXECUTE ON FUNCTION public.current_role_level() TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- Last-owner guard. Any UPDATE that takes the role away from 'owner', or any DELETE of an owner row
-- (including the cascade from deleting the auth user), fails if no other owner would remain.
-- The other owner rows are locked FOR UPDATE first, so two owners demoting each other at the same
-- moment cannot both succeed. Also pins user_id and created_at, and stamps updated_at.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_users_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  others INTEGER;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.user_id IS DISTINCT FROM OLD.user_id THEN
      RAISE EXCEPTION 'admin_users.user_id cannot be changed' USING ERRCODE = 'check_violation';
    END IF;
    NEW.created_at := OLD.created_at;
    NEW.updated_at := now();
  END IF;

  IF OLD.role = 'owner' AND (TG_OP = 'DELETE' OR NEW.role IS DISTINCT FROM 'owner') THEN
    PERFORM 1 FROM public.admin_users au WHERE au.role = 'owner' FOR UPDATE;
    SELECT count(*) INTO others
      FROM public.admin_users au
     WHERE au.role = 'owner' AND au.user_id <> OLD.user_id;
    IF others = 0 THEN
      RAISE EXCEPTION 'Cannot remove or demote the last owner' USING ERRCODE = 'check_violation',
        HINT = 'Make another user an owner first.';
    END IF;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS admin_users_guard ON public.admin_users;
CREATE TRIGGER admin_users_guard
  BEFORE UPDATE OR DELETE ON public.admin_users
  FOR EACH ROW
  EXECUTE FUNCTION public.admin_users_guard();

-- ----------------------------------------------------------------------------
-- Backfill: every auth user that exists when this runs becomes an owner. Locally that is
-- admin@steelboxdirect.local. On a fresh cloud project there are no users yet when `db push` runs;
-- scripts/supabase-create-admin.mjs creates the first user AND gives it the owner row.
-- ----------------------------------------------------------------------------
INSERT INTO public.admin_users (user_id, role)
SELECT u.id, 'owner' FROM auth.users u
ON CONFLICT (user_id) DO NOTHING;

-- admin_users policies: everyone listed reads their own row; owners read every row. No write
-- policy for authenticated at all (writes go through the service role).
DROP POLICY IF EXISTS "Users read own role" ON public.admin_users;
CREATE POLICY "Users read own role" ON public.admin_users FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "Owners read all roles" ON public.admin_users;
CREATE POLICY "Owners read all roles" ON public.admin_users FOR SELECT TO authenticated
  USING ((SELECT public.current_role_level()) = 'owner');

DROP POLICY IF EXISTS "Service role full access on admin users" ON public.admin_users;
CREATE POLICY "Service role full access on admin users" ON public.admin_users FOR ALL TO service_role
  USING (true) WITH CHECK (true);

REVOKE ALL ON public.admin_users FROM anon;
REVOKE ALL ON public.admin_users FROM authenticated;
GRANT SELECT ON public.admin_users TO authenticated;
GRANT ALL ON public.admin_users TO service_role;

-- ----------------------------------------------------------------------------
-- leads
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "Master Admin leads access" ON public.leads;

DROP POLICY IF EXISTS "Listed users read leads" ON public.leads;
CREATE POLICY "Listed users read leads" ON public.leads FOR SELECT TO authenticated
  USING ((SELECT public.current_role_level()) IN ('owner', 'sales', 'viewer'));

DROP POLICY IF EXISTS "Owner and sales update leads" ON public.leads;
CREATE POLICY "Owner and sales update leads" ON public.leads FOR UPDATE TO authenticated
  USING ((SELECT public.current_role_level()) IN ('owner', 'sales'))
  WITH CHECK ((SELECT public.current_role_level()) IN ('owner', 'sales'));

-- Leads arrive through the service role (submit-quote, importer). Owner keeps manual insert.
DROP POLICY IF EXISTS "Owner inserts leads" ON public.leads;
CREATE POLICY "Owner inserts leads" ON public.leads FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.current_role_level()) = 'owner');

DROP POLICY IF EXISTS "Owner deletes leads" ON public.leads;
CREATE POLICY "Owner deletes leads" ON public.leads FOR DELETE TO authenticated
  USING ((SELECT public.current_role_level()) = 'owner');

-- TRUNCATE ignores RLS entirely; authenticated never needs it (nor TRIGGER / REFERENCES).
REVOKE TRUNCATE, TRIGGER, REFERENCES ON public.leads FROM authenticated;

-- ----------------------------------------------------------------------------
-- lead_status_history: read for every level. Rows are written by the SECURITY DEFINER trigger
-- log_status_change(), and removed by the ON DELETE CASCADE from leads, so the browser never
-- writes them.
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "Master Admin history access" ON public.lead_status_history;

DROP POLICY IF EXISTS "Listed users read history" ON public.lead_status_history;
CREATE POLICY "Listed users read history" ON public.lead_status_history FOR SELECT TO authenticated
  USING ((SELECT public.current_role_level()) IN ('owner', 'sales', 'viewer'));

REVOKE ALL ON public.lead_status_history FROM authenticated;
GRANT SELECT ON public.lead_status_history TO authenticated;

-- ----------------------------------------------------------------------------
-- lead_emails: read for every level; writes stay with the service role (see header).
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "Admins read lead emails" ON public.lead_emails;
DROP POLICY IF EXISTS "Listed users read lead emails" ON public.lead_emails;
CREATE POLICY "Listed users read lead emails" ON public.lead_emails FOR SELECT TO authenticated
  USING ((SELECT public.current_role_level()) IN ('owner', 'sales', 'viewer'));

-- ----------------------------------------------------------------------------
-- saved_reports: read for every level; insert/update/delete for owner and sales.
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "Admins manage saved reports" ON public.saved_reports;

DROP POLICY IF EXISTS "Listed users read saved reports" ON public.saved_reports;
CREATE POLICY "Listed users read saved reports" ON public.saved_reports FOR SELECT TO authenticated
  USING ((SELECT public.current_role_level()) IN ('owner', 'sales', 'viewer'));

DROP POLICY IF EXISTS "Owner and sales insert saved reports" ON public.saved_reports;
CREATE POLICY "Owner and sales insert saved reports" ON public.saved_reports FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.current_role_level()) IN ('owner', 'sales'));

DROP POLICY IF EXISTS "Owner and sales update saved reports" ON public.saved_reports;
CREATE POLICY "Owner and sales update saved reports" ON public.saved_reports FOR UPDATE TO authenticated
  USING ((SELECT public.current_role_level()) IN ('owner', 'sales'))
  WITH CHECK ((SELECT public.current_role_level()) IN ('owner', 'sales'));

DROP POLICY IF EXISTS "Owner and sales delete saved reports" ON public.saved_reports;
CREATE POLICY "Owner and sales delete saved reports" ON public.saved_reports FOR DELETE TO authenticated
  USING ((SELECT public.current_role_level()) IN ('owner', 'sales'));

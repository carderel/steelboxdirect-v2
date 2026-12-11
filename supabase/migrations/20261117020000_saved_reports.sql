-- ============================================================================
-- saved_reports: named report-builder configs for /admin/reports
-- ============================================================================
--
-- Written and read from the browser by the signed-in admin (publishable key + session), so RLS is
-- the control. Signups are OFF, so authenticated = the admin (see docs/supabase-setup.md); the
-- policy lets any authenticated user manage every saved report, which matches the leads table.
-- anon gets no grant and no policy: an anon REST call is denied outright.
--
-- config is the ReportConfig object from src/lib/reports.ts. The page runs it through
-- normalizeConfig() on load, so a stale or hand-edited row cannot break the page.
--
-- The leads table, its immutability trigger, lead_status_history and lead_emails are not touched.
-- ============================================================================

CREATE TABLE IF NOT EXISTS saved_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),
  config JSONB NOT NULL CHECK (jsonb_typeof(config) = 'object'),
  created_by UUID DEFAULT auth.uid(),   -- no FK, same reasoning as lead_emails.sent_by
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS saved_reports_name_key ON saved_reports (lower(btrim(name)));

CREATE OR REPLACE FUNCTION saved_reports_touch_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  NEW.created_at = OLD.created_at;
  NEW.created_by = OLD.created_by;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = '';

DROP TRIGGER IF EXISTS saved_reports_touch ON saved_reports;
CREATE TRIGGER saved_reports_touch
  BEFORE UPDATE ON saved_reports
  FOR EACH ROW
  EXECUTE FUNCTION saved_reports_touch_updated_at();

ALTER TABLE saved_reports ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins manage saved reports" ON saved_reports;
CREATE POLICY "Admins manage saved reports" ON saved_reports FOR ALL TO authenticated
  USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Service role full access on saved reports" ON saved_reports;
CREATE POLICY "Service role full access on saved reports" ON saved_reports FOR ALL TO service_role
  USING (true) WITH CHECK (true);

REVOKE ALL ON saved_reports FROM anon;
REVOKE ALL ON saved_reports FROM authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON saved_reports TO authenticated;
GRANT ALL ON saved_reports TO service_role;

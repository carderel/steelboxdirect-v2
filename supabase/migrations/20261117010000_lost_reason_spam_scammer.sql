-- Add 'spam' and 'scammer' as lost reasons.
--
-- The dashboard's "Reason Lost" dropdown (src/components/AdminDashboard.tsx) gains Spam and
-- Scammer, so the leads_lost_reason_check constraint must accept them. The constraint keeps the
-- NULL allowance from 20260921000000 (FIX 4). Only the CHECK changes; the column default, the
-- immutability trigger and lead_status_history are not touched.

ALTER TABLE leads DROP CONSTRAINT IF EXISTS leads_lost_reason_check;
ALTER TABLE leads ADD CONSTRAINT leads_lost_reason_check
  CHECK (lost_reason IS NULL OR lost_reason IN ('price','timing','competitor','unqualified','no_response','spam','scammer','other'));

-- Store every field the seller notification email carries.
--
-- Owner ruling 2026-11-17: "Every field should be saved. We never know what kind of info we might
-- need." Until now quantity, payment intent and delivery method lived only in the seller email.
-- This migration gives each of them a column, adds a catch-all jsonb so a field with no column is
-- still kept, and marks rows that came from a bulk import rather than the live form.
--
-- Every new column is NULLABLE with NO CHECK constraint, on purpose:
--   * an unknown column or a tight CHECK on the live insert is how this project lost 104 days of
--     leads in June 2026; loose free text cannot reject a lead;
--   * historical emails carry older or free-text values that must never be refused on import.
-- Existing rows get NULL; nothing is backfilled here.
--
-- The immutability trigger (prevent_immutable_update, BEFORE UPDATE only) is NOT changed. INSERTs
-- are never checked by it, so the import and the live form can write these columns on insert. The
-- new columns are not in its list, so they stay editable after insert.

ALTER TABLE leads
  -- Form values, same codes the /quote/ form posts:
  ADD COLUMN IF NOT EXISTS quantity text,            -- '1' | '2_4' | '5_9' | '10_19' | '20_plus' (or raw label if unknown)
  ADD COLUMN IF NOT EXISTS payment_intent text,      -- 'buy_outright' | 'rent_to_own' | 'not_sure' (or raw label)
  ADD COLUMN IF NOT EXISTS receive_method text,      -- 'delivery' | 'pickup' (seller email "Method:")
  ADD COLUMN IF NOT EXISTS rto_bulk_requested boolean, -- asked for rent-to-own above the RTO quantity cap
  ADD COLUMN IF NOT EXISTS utm_campaign text,        -- campaign attribution (not in the email today)
  ADD COLUMN IF NOT EXISTS priority_label text,      -- 'Priority' | 'Standard' | 'Lower' | 'BULK - Priority'
  -- Every parsed field, label -> value, exactly as shown, so nothing is ever lost:
  ADD COLUMN IF NOT EXISTS raw_fields jsonb,
  -- Provenance. NULL = live form lead. 'email_import' = scripts/import-lead-emails.mjs.
  ADD COLUMN IF NOT EXISTS import_source text,
  ADD COLUMN IF NOT EXISTS import_ref text;          -- for imports: the source email's Message-ID

CREATE INDEX IF NOT EXISTS idx_leads_import_source ON leads(import_source);

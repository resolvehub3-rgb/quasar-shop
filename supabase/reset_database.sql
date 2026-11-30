-- ============================================================================
-- reset_database.sql
-- Complete reset of the Quasar Shop application data.
-- Run this in the Supabase SQL Editor (service role) to wipe all shop data
-- while keeping the schema intact. Re-run migrations/seed data afterwards
-- if required.
-- ============================================================================

-- 1) Truncate every public table (CASCADE handles foreign keys).
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT tablename
    FROM pg_tables
    WHERE schemaname = 'public'
  LOOP
    EXECUTE 'TRUNCATE TABLE public.' || quote_ident(r.tablename) || ' CASCADE';
  END LOOP;
END $$;

-- 2) Reset any sequences that back (non-uuid) columns.
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT sequence_name
    FROM information_schema.sequences
    WHERE sequence_schema = 'public'
  LOOP
    EXECUTE 'ALTER SEQUENCE public.' || quote_ident(r.sequence_name) || ' RESTART WITH 1';
  END LOOP;
END $$;

-- 3) Clear stored files (optional; uncomment if storage is configured).
-- DELETE FROM storage.objects WHERE bucket_id IN ('product-images', 'expense-evidence', 'receipts');
-- DELETE FROM storage.buckets WHERE id IN ('product-images', 'expense-evidence', 'receipts');

-- 4) (Optional) Remove all Supabase Auth accounts for a fully fresh start.
--    Requires service-role privileges; uncomment to also reset logins.
-- DELETE FROM auth.users;

-- After running this script, the app's "First Setup" button will reappear
-- because no shop_settings row exists yet.

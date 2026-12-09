-- The application has one tenant and no Super Admin: drops the 15 tables only the Super Admin used.
-- Schema `lms_ss` (KANVAS_DB_SCHEMA); replace it if your database uses another. Never run it on a schema that still holds
-- a multi-tenant installation.
-- Stops without changing anything if any of the tables has a row in it. Safe to re-run.
-- Afterwards run:  python -m app.setup_db   (it creates the tenant tables that take the names certificates and scorm_progress)
BEGIN;

DO $$
DECLARE
  dropped text[] := ARRAY[
    'plan_courses', 'subscriptions', 'payments', 'payment_links', 'plans', 'provisioning_records', 'tenant_features', 'features',
    'feature_toggles', 'tenant_status_events', 'usage_snapshots', 'audit_logs', 'certificates', 'scorm_progress', 'platform_users'];
  t text;
  n bigint;
  fk record;
BEGIN
  -- certificates and scorm_progress are also names of tenant tables: once those exist (they have a tenant_id), leave them alone
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'lms_ss' AND table_name IN ('certificates', 'scorm_progress') AND column_name = 'tenant_id') THEN
    dropped := array_remove(array_remove(dropped, 'certificates'), 'scorm_progress');
  END IF;

  FOREACH t IN ARRAY dropped LOOP
    IF to_regclass(format('lms_ss.%I', t)) IS NULL THEN CONTINUE; END IF;
    EXECUTE format('LOCK TABLE lms_ss.%I IN ACCESS EXCLUSIVE MODE', t);
    EXECUTE format('SELECT count(*) FROM lms_ss.%I', t) INTO n;
    IF n > 0 THEN RAISE EXCEPTION 'lms_ss.% has % row(s): nothing was dropped', t, n; END IF;
  END LOOP;

  -- the tables that stay no longer point at the ones that go (courses.created_by / approved_by, tenants.plan_id)
  FOR fk IN
    SELECT c.conname, c.conrelid::regclass AS tbl FROM pg_constraint c
    JOIN pg_class f ON f.oid = c.conrelid JOIN pg_class r ON r.oid = c.confrelid
    JOIN pg_namespace fn ON fn.oid = f.relnamespace JOIN pg_namespace rn ON rn.oid = r.relnamespace
    WHERE c.contype = 'f' AND fn.nspname = 'lms_ss' AND rn.nspname = 'lms_ss'
      AND r.relname = ANY (dropped) AND NOT f.relname = ANY (dropped)
  LOOP
    EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', fk.tbl, fk.conname);
  END LOOP;
  ALTER TABLE IF EXISTS lms_ss.tenants DROP COLUMN IF EXISTS plan_id;

  -- in this order nothing points at a table that is already gone; no CASCADE, so anything unexpected stops the script
  FOREACH t IN ARRAY dropped LOOP
    EXECUTE format('DROP TABLE IF EXISTS lms_ss.%I', t);
  END LOOP;
END $$;

COMMIT;

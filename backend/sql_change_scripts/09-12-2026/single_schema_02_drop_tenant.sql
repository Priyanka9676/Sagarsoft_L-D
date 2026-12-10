-- STEP 2 of 3: remove everything that belonged to tenants, and the columns that are no longer needed.  Run after 01.
--
--   * drops the tenants and tenant_courses tables;
--   * drops tenant_id from every table (this also removes the unique constraints and indexes that contained it);
--   * drops users.email_enc / email_hash (e-mail is the plain lower-cased users.email),
--     the status columns folded into is_active, the old course columns (price, type, lms_course_id, approval_status,
--     approved_by, approved_at, rejection_reason, is_tenant_creation, tenant_creator_id), role_privileges.granted_at / granted_by;
--   * widens roles / privileges / role_privileges ids to bigint (as the models say).
--
-- The foreign keys that included tenant_id (or pointed at tenants / tenant_courses) are dropped first; step 3 puts back
-- plain one-column versions of them. DESTRUCTIVE: the dropped data cannot be recovered without a backup.
-- Schema `lms_ss` (KANVAS_DB_SCHEMA); replace it everywhere if your database uses another one. Safe to re-run.
BEGIN;

CREATE OR REPLACE FUNCTION pg_temp.has_col(tbl text, col text) RETURNS boolean LANGUAGE sql AS $$
  SELECT EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema = 'lms_ss' AND table_name = tbl AND column_name = col)
$$;

-- refuse to run if step 1 was skipped
DO $$
BEGIN
  IF NOT pg_temp.has_col('users', 'modified_by') OR NOT pg_temp.has_col('certificate_templates', 'is_current')
     OR NOT pg_temp.has_col('role_privileges', 'is_default') THEN
    RAISE EXCEPTION 'Run single_schema_01_prepare.sql first.';
  END IF;
END $$;

-- 1) foreign keys that touch tenant_id, tenants or tenant_courses ---------------------------------------------------------
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT c.conrelid::regclass AS tbl, c.conname
      FROM pg_constraint c
     WHERE c.contype = 'f'
       AND c.connamespace = 'lms_ss'::regnamespace
       AND (EXISTS (SELECT 1 FROM pg_attribute a
                     WHERE a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey) AND a.attname = 'tenant_id')
            OR c.confrelid IN (SELECT oid FROM pg_class
                                WHERE relnamespace = 'lms_ss'::regnamespace AND relname IN ('tenants', 'tenant_courses')))
  LOOP
    EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', r.tbl, r.conname);
  END LOOP;
END $$;

-- 2) the tenant tables ---------------------------------------------------------------------------------------------------------
-- the Helpdesk / Ticket Queue tables of the removed feature (they carry tenant_id); refuse to drop them if they hold rows
DO $$
DECLARE t text; n bigint;
BEGIN
  FOREACH t IN ARRAY ARRAY['ticket_attachments', 'ticket_history', 'tickets'] LOOP
    IF to_regclass('lms_ss.' || t) IS NOT NULL THEN
      EXECUTE format('SELECT count(*) FROM lms_ss.%I', t) INTO n;
      IF n > 0 THEN RAISE EXCEPTION 'lms_ss.% still has % rows; back them up and empty it first.', t, n; END IF;
      EXECUTE format('DROP TABLE lms_ss.%I', t);
    END IF;
  END LOOP;
END $$;
DROP TABLE IF EXISTS lms_ss.tenant_courses;
DROP TABLE IF EXISTS lms_ss.tenants;

-- 3) tenant_id (and with it every unique constraint / index that listed it) ---------------------------------------------------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'audit_log', 'batches', 'calendar_events', 'certificate_templates', 'certificates', 'course_announcements',
    'course_feedback', 'enrollments', 'hr_policies', 'hr_policy_acknowledgements', 'hr_policy_versions',
    'hr_policy_workflow_history', 'module_progress', 'notification_log', 'notification_templates', 'quiz_attempts',
    'refresh_tokens', 'role_privileges', 'scorm_progress', 'settings', 'user_notifications', 'users'
  ] LOOP
    EXECUTE format('ALTER TABLE lms_ss.%I DROP COLUMN IF EXISTS tenant_id', t);
  END LOOP;
END $$;

-- 4) columns that are no longer used --------------------------------------------------------------------------------------------
ALTER TABLE lms_ss.users
  DROP COLUMN IF EXISTS email_enc,
  DROP COLUMN IF EXISTS email_hash;

ALTER TABLE lms_ss.courses
  DROP COLUMN IF EXISTS status,            -- is_active now
  DROP COLUMN IF EXISTS price,
  DROP COLUMN IF EXISTS type,
  DROP COLUMN IF EXISTS lms_course_id,
  DROP COLUMN IF EXISTS approval_status,
  DROP COLUMN IF EXISTS approved_by,
  DROP COLUMN IF EXISTS approved_at,
  DROP COLUMN IF EXISTS rejection_reason,
  DROP COLUMN IF EXISTS is_tenant_creation,
  DROP COLUMN IF EXISTS tenant_creator_id;

ALTER TABLE lms_ss.course_categories  DROP COLUMN IF EXISTS status;
ALTER TABLE lms_ss.course_modules     DROP COLUMN IF EXISTS status;
ALTER TABLE lms_ss.certificate_templates
  DROP COLUMN IF EXISTS status,
  DROP COLUMN IF EXISTS is_tenant_creation;
ALTER TABLE lms_ss.role_privileges
  DROP COLUMN IF EXISTS granted_at,
  DROP COLUMN IF EXISTS granted_by;

-- 5) key types as in the models (bigint) --------------------------------------------------------------------------------------------
ALTER TABLE lms_ss.roles           ALTER COLUMN id TYPE bigint;
ALTER TABLE lms_ss.privileges      ALTER COLUMN id TYPE bigint;
ALTER TABLE lms_ss.role_privileges ALTER COLUMN id TYPE bigint,
                                   ALTER COLUMN role_id TYPE bigint,
                                   ALTER COLUMN privilege_id TYPE bigint;
ALTER TABLE lms_ss.users           ALTER COLUMN role_id TYPE bigint;

COMMIT;

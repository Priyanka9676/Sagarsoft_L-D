-- STEP 1 of 3: one schema, one organisation, one base for every table.  (Run 01, then 02, then 03.)
--
-- What the application now expects (backend/app/models):
--   * no tenant_id anywhere, no tenants / tenant_courses tables, tenant_settings becomes `settings`;
--   * every table carries the same five columns: is_active, created_at, modified_at, created_by, modified_by
--     (the old updated_by is renamed modified_by; created_by / modified_by are bigint, with no foreign key);
--   * `status` columns that only meant Active / Inactive are folded into is_active
--       courses, course_categories, course_modules, certificate_templates  (Active -> is_active true)
--     the workflow `status` columns stay: batches, enrollments, calendar_events, notification_log, hr_policy_versions;
--   * role_privileges / notification_templates: default rows were `tenant_id IS NULL`, now `is_default = true`;
--   * certificate_templates.is_current = "latest version of its certificate" (this is what is_active used to mean there).
--
-- THIS STEP only prepares: it checks the data, adds columns, and converts values while the old columns still exist.
-- Nothing is dropped. Take a backup first. Safe to re-run (every change is skipped when already done).
--
-- Schema `lms_ss` is written out below (KANVAS_DB_SCHEMA); replace it everywhere if your database uses another one.
-- Run each file as a whole, in one session (psql -f, or the whole file in your SQL client): they use temporary helpers.
BEGIN;

CREATE OR REPLACE FUNCTION pg_temp.has_col(tbl text, col text) RETURNS boolean LANGUAGE sql AS $$
  SELECT EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema = 'lms_ss' AND table_name = tbl AND column_name = col)
$$;

-- 0) checks: stop (nothing changes) when the data cannot be merged into one organisation -----------------------------------
DO $$
DECLARE n bigint;
BEGIN
  IF to_regclass('lms_ss.tenants') IS NOT NULL THEN
    EXECUTE 'SELECT count(*) FROM lms_ss.tenants' INTO n;
    IF n > 1 THEN
      RAISE EXCEPTION 'lms_ss.tenants has % rows: this migration is for ONE organisation. Remove the others (and their data) first.', n;
    END IF;
  END IF;

  IF pg_temp.has_col('users', 'tenant_id') THEN
    EXECUTE 'SELECT count(DISTINCT tenant_id) FROM lms_ss.users' INTO n;
    IF n > 1 THEN
      RAISE EXCEPTION 'users belong to % tenants: this migration is for ONE organisation.', n;
    END IF;
  END IF;

  -- e-mail addresses are kept in the plain, lower-cased column `email`. An address that exists ONLY encrypted
  -- (email_enc, with email empty) cannot be decrypted in SQL: decrypt it with the old key and fill `email` first.
  IF pg_temp.has_col('users', 'email_enc') THEN
    EXECUTE 'SELECT count(*) FROM lms_ss.users WHERE email IS NULL AND email_enc IS NOT NULL' INTO n;
    IF n > 0 THEN
      RAISE EXCEPTION '% users have an encrypted e-mail but no plain e-mail. Fill users.email for them (decrypt with the old PII key), then re-run.', n;
    END IF;
  END IF;

  EXECUTE 'SELECT count(*) FROM (SELECT lower(btrim(email)) FROM lms_ss.users WHERE email IS NOT NULL AND btrim(email) <> ''''
           GROUP BY 1 HAVING count(*) > 1) d' INTO n;
  IF n > 0 THEN RAISE EXCEPTION '% e-mail addresses are used by more than one user (ignoring case). Fix them first.', n; END IF;

  EXECUTE 'SELECT count(*) FROM (SELECT employee_code FROM lms_ss.users GROUP BY 1 HAVING count(*) > 1) d' INTO n;
  IF n > 0 THEN RAISE EXCEPTION '% employee codes are used more than once. Fix them first.', n; END IF;

  EXECUTE 'SELECT count(*) FROM (SELECT code FROM lms_ss.courses GROUP BY 1 HAVING count(*) > 1) d' INTO n;
  IF n > 0 THEN RAISE EXCEPTION '% course codes are used more than once (courses.code is unique now). Fix them first.', n; END IF;
END $$;

-- 1) tenant_settings -> settings (the tenant_id column goes in step 2) ---------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('lms_ss.tenant_settings') IS NOT NULL AND to_regclass('lms_ss.settings') IS NULL THEN
    ALTER TABLE lms_ss.tenant_settings RENAME TO settings;
  END IF;
END $$;

-- 2) the five audit columns on every table ----------------------------------------------------------------------------------
DO $$
DECLARE
  t text;
  c text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'audit_log', 'batches', 'brands', 'calendar_events', 'certificate_templates', 'certificates', 'course_announcements',
    'course_categories', 'course_feedback', 'course_modules', 'courses', 'enrollments', 'hr_policies',
    'hr_policy_acknowledgements', 'hr_policy_versions', 'hr_policy_workflow_history', 'module_progress',
    'notification_log', 'notification_templates', 'privileges', 'quiz_attempts', 'quiz_questions', 'refresh_tokens',
    'role_privileges', 'roles', 'scorm_packages', 'scorm_progress', 'settings', 'user_notifications', 'users'
  ] LOOP
    -- updated_at / updated_by were the old names of modified_at / modified_by
    IF pg_temp.has_col(t, 'updated_at') AND NOT pg_temp.has_col(t, 'modified_at') THEN
      EXECUTE format('ALTER TABLE lms_ss.%I RENAME COLUMN updated_at TO modified_at', t);
    END IF;
    IF pg_temp.has_col(t, 'updated_by') THEN
      IF pg_temp.has_col(t, 'modified_by') THEN
        EXECUTE format('UPDATE lms_ss.%I SET modified_by = updated_by WHERE modified_by IS NULL', t);
        EXECUTE format('ALTER TABLE lms_ss.%I DROP COLUMN updated_by', t);
      ELSE
        EXECUTE format('ALTER TABLE lms_ss.%I RENAME COLUMN updated_by TO modified_by', t);
      END IF;
    END IF;

    EXECUTE format('ALTER TABLE lms_ss.%I
        ADD COLUMN IF NOT EXISTS created_at  timestamp NOT NULL DEFAULT (now() AT TIME ZONE ''utc''),
        ADD COLUMN IF NOT EXISTS modified_at timestamp NOT NULL DEFAULT (now() AT TIME ZONE ''utc''),
        ADD COLUMN IF NOT EXISTS created_by  bigint,
        ADD COLUMN IF NOT EXISTS modified_by bigint,
        ADD COLUMN IF NOT EXISTS is_active   boolean   NOT NULL DEFAULT true', t);

    -- naive UTC timestamps everywhere (brands used timestamptz)
    FOREACH c IN ARRAY ARRAY['created_at', 'modified_at'] LOOP
      IF (SELECT data_type FROM information_schema.columns
           WHERE table_schema = 'lms_ss' AND table_name = t AND column_name = c) = 'timestamp with time zone' THEN
        EXECUTE format('ALTER TABLE lms_ss.%I ALTER COLUMN %I TYPE timestamp USING %I AT TIME ZONE ''utc''', t, c, c);
      END IF;
      EXECUTE format('UPDATE lms_ss.%I SET %I = now() AT TIME ZONE ''utc'' WHERE %I IS NULL', t, c, c);
      EXECUTE format('ALTER TABLE lms_ss.%I ALTER COLUMN %I SET NOT NULL', t, c);
    END LOOP;

    EXECUTE format('ALTER TABLE lms_ss.%I ALTER COLUMN created_by TYPE bigint, ALTER COLUMN modified_by TYPE bigint', t);
  END LOOP;
END $$;

-- 3) status -> is_active (the old values are still read here; the status columns are dropped in step 2) --------------------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['courses', 'course_categories', 'course_modules'] LOOP
    IF pg_temp.has_col(t, 'status') THEN
      EXECUTE format('UPDATE lms_ss.%I SET is_active = (status = ''Active'')', t);
    END IF;
  END LOOP;

  -- certificate_templates: the old is_active meant "latest version" -> is_current; status Active/Inactive -> is_active
  -- (only the first time: once is_current exists, is_active already means Active / Inactive)
  IF NOT pg_temp.has_col('certificate_templates', 'is_current') THEN
    ALTER TABLE lms_ss.certificate_templates ADD COLUMN is_current boolean NOT NULL DEFAULT true;
    IF pg_temp.has_col('certificate_templates', 'status') THEN
      UPDATE lms_ss.certificate_templates SET is_current = is_active;
      UPDATE lms_ss.certificate_templates SET is_active = (status = 'Active');
    END IF;
  END IF;

  -- courses that were not approved stay hidden (the approval flow is gone; anything not approved is switched off)
  IF pg_temp.has_col('courses', 'approval_status') THEN
    UPDATE lms_ss.courses SET is_active = false WHERE approval_status IS DISTINCT FROM 'approved';
  END IF;
END $$;

-- 4) default rows: tenant_id IS NULL -> is_default = true -----------------------------------------------------------------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['role_privileges', 'notification_templates'] LOOP
    EXECUTE format('ALTER TABLE lms_ss.%I ADD COLUMN IF NOT EXISTS is_default boolean NOT NULL DEFAULT false', t);
    IF pg_temp.has_col(t, 'tenant_id') THEN
      EXECUTE format('UPDATE lms_ss.%I SET is_default = (tenant_id IS NULL)', t);
    END IF;
  END LOOP;
END $$;

-- 5) e-mail: plain, trimmed, lower-cased; an empty string is no e-mail -----------------------------------------------------------
UPDATE lms_ss.users SET email = NULLIF(lower(btrim(email)), '') WHERE email IS NOT NULL AND email IS DISTINCT FROM NULLIF(lower(btrim(email)), '');

COMMIT;

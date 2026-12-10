-- STEP 3 of 3: unique constraints, indexes and foreign keys without tenant_id.  Run after 02.
--
-- Puts back (as plain one-column rules) what the tenant_id versions used to enforce:
--   unique: users.email, users.employee_code, courses.code, settings.key, enrollments (user, course, batch),
--           hr_policy_versions (policy, version), hr_policy_acknowledgements (version, user), role_privileges (role, privilege, is_default),
--           notification_templates (template_key, is_default), the hr_policies number / name, the notification de-duplication key
--   indexes and foreign keys exactly as backend/app/models declare them.
-- Anything that already exists (by name or by the same columns) is skipped. If existing rows break a rule, the statement fails
-- and the whole step rolls back: fix the rows named in the error and run it again.
-- Schema `lms_ss` (KANVAS_DB_SCHEMA); replace it everywhere if your database uses another one. Safe to re-run.
BEGIN;

-- helper: UNIQUE constraint unless the table already has one with that name or over those columns ------------------------------
CREATE OR REPLACE FUNCTION pg_temp.add_unique(tbl text, cname text, cols text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE rel regclass := ('lms_ss.' || tbl)::regclass;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_constraint c
              WHERE c.conrelid = rel AND c.contype IN ('u', 'p')
                AND (c.conname = cname
                     OR (SELECT array_agg(a.attname::text ORDER BY k.ord)
                           FROM unnest(c.conkey) WITH ORDINALITY k(attnum, ord)
                           JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.attnum)
                        = string_to_array(replace(cols, ' ', ''), ',')))
  THEN
    RETURN;
  END IF;
  EXECUTE format('ALTER TABLE %s ADD CONSTRAINT %I UNIQUE (%s)', rel, cname, cols);
END $$;

-- helper: FOREIGN KEY unless one over the same columns to the same table exists ----------------------------------------------------
CREATE OR REPLACE FUNCTION pg_temp.add_fk(tbl text, cols text, reftbl text, refcols text, cname text, ondelete text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE rel regclass := ('lms_ss.' || tbl)::regclass;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_constraint c
              WHERE c.conrelid = rel AND c.contype = 'f' AND c.confrelid = ('lms_ss.' || reftbl)::regclass
                AND (SELECT array_agg(a.attname::text ORDER BY k.ord)
                       FROM unnest(c.conkey) WITH ORDINALITY k(attnum, ord)
                       JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.attnum)
                    = string_to_array(replace(cols, ' ', ''), ','))
  THEN
    RETURN;
  END IF;
  EXECUTE format('ALTER TABLE %s ADD CONSTRAINT %I FOREIGN KEY (%s) REFERENCES lms_ss.%I (%s)%s',
                 rel, cname, cols, reftbl, refcols, CASE WHEN ondelete IS NULL THEN '' ELSE ' ON DELETE ' || ondelete END);
END $$;

-- refuse to run if step 2 was skipped
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'lms_ss' AND column_name = 'tenant_id') THEN
    RAISE EXCEPTION 'tenant_id is still in the schema: run single_schema_02_drop_tenant.sql first.';
  END IF;
END $$;

-- 1) unique constraints -------------------------------------------------------------------------------------------------------------------
SELECT pg_temp.add_unique('users',                      'uq_users_email',                    'email');
SELECT pg_temp.add_unique('users',                      'uq_users_employee_code',            'employee_code');
SELECT pg_temp.add_unique('courses',                    'courses_code_key',                  'code');
SELECT pg_temp.add_unique('settings',                   'settings_key_key',                  'key');
SELECT pg_temp.add_unique('batches',                    'batches_batch_id_user_id_key',      'batch_id, user_id');
SELECT pg_temp.add_unique('enrollments',                'uq_enrollments_user_course_batch',  'user_id, course_id, batch_id');
SELECT pg_temp.add_unique('hr_policy_versions',         'uq_hrver_number',                   'policy_id, version_number');
SELECT pg_temp.add_unique('hr_policy_acknowledgements', 'uq_hrack',                          'policy_version_id, user_id');
SELECT pg_temp.add_unique('role_privileges',            'uq_role_privileges',                'role_id, privilege_id, is_default');

-- 2) indexes (the tenant_id ones went with the column; these are the models' versions) --------------------------------------------------
CREATE INDEX        IF NOT EXISTS ix_audit_time                 ON lms_ss.audit_log (created_at);
CREATE INDEX        IF NOT EXISTS ix_batches_user               ON lms_ss.batches (user_id);
CREATE INDEX        IF NOT EXISTS ix_batches_status             ON lms_ss.batches (status);
CREATE INDEX        IF NOT EXISTS ix_batches_batch              ON lms_ss.batches (batch_id);
CREATE INDEX        IF NOT EXISTS ix_calendar_course            ON lms_ss.calendar_events (course_id, starts_at);
CREATE INDEX        IF NOT EXISTS ix_calendar_start             ON lms_ss.calendar_events (starts_at);
CREATE INDEX        IF NOT EXISTS ix_cert_issued                ON lms_ss.certificates (issued_at);
CREATE INDEX        IF NOT EXISTS ix_announce_course            ON lms_ss.course_announcements (course_id, created_at);
CREATE INDEX        IF NOT EXISTS ix_fb_course                  ON lms_ss.course_feedback (course_id);
CREATE INDEX        IF NOT EXISTS ix_enr_batch                  ON lms_ss.enrollments (batch_id);
CREATE INDEX        IF NOT EXISTS ix_enr_user                   ON lms_ss.enrollments (user_id);
CREATE INDEX        IF NOT EXISTS ix_enr_status                 ON lms_ss.enrollments (status);
CREATE INDEX        IF NOT EXISTS ix_enr_course                 ON lms_ss.enrollments (course_id);
CREATE UNIQUE INDEX IF NOT EXISTS ux_hrpol_active_number        ON lms_ss.hr_policies (lower(policy_number)) WHERE is_active;
CREATE UNIQUE INDEX IF NOT EXISTS ux_hrpol_active_name          ON lms_ss.hr_policies (lower(policy_name)) WHERE is_active;
CREATE INDEX        IF NOT EXISTS ix_hrack_user                 ON lms_ss.hr_policy_acknowledgements (user_id);
CREATE INDEX        IF NOT EXISTS ix_hrver_status               ON lms_ss.hr_policy_versions (status);
CREATE INDEX        IF NOT EXISTS ix_hrhist_version             ON lms_ss.hr_policy_workflow_history (policy_version_id, created_at);
CREATE INDEX        IF NOT EXISTS ix_notif_recipient            ON lms_ss.notification_log (recipient_user_id);
CREATE INDEX        IF NOT EXISTS ix_notif_pending              ON lms_ss.notification_log (status, modified_at) WHERE status = 'pending';
CREATE INDEX        IF NOT EXISTS ix_notif_sent                 ON lms_ss.notification_log (sent_at);
CREATE UNIQUE INDEX IF NOT EXISTS ux_notif_dedupe               ON lms_ss.notification_log (recipient_user_id, channel, dedupe_key) WHERE dedupe_key IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS ux_tpl_key                    ON lms_ss.notification_templates (template_key, is_default);
CREATE UNIQUE INDEX IF NOT EXISTS ux_quiz_final_attempt         ON lms_ss.quiz_attempts (enrollment_id, attempt_no) WHERE module_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS ux_quiz_module_attempt        ON lms_ss.quiz_attempts (enrollment_id, module_id, attempt_no) WHERE module_id IS NOT NULL;
CREATE INDEX        IF NOT EXISTS ix_refresh_family             ON lms_ss.refresh_tokens (family_id);
CREATE INDEX        IF NOT EXISTS ix_refresh_user               ON lms_ss.refresh_tokens (user_id);
CREATE INDEX        IF NOT EXISTS ix_scorm_pkg                  ON lms_ss.scorm_progress (package_id);
CREATE INDEX        IF NOT EXISTS ix_unotif_entity              ON lms_ss.user_notifications (entity_type, entity_id);
CREATE INDEX        IF NOT EXISTS ix_unotif_user_unread         ON lms_ss.user_notifications (user_id) WHERE is_read = false AND is_active = true;
CREATE INDEX        IF NOT EXISTS ix_unotif_user_time           ON lms_ss.user_notifications (user_id, created_at);
CREATE INDEX        IF NOT EXISTS ix_lms_ss_courses_category    ON lms_ss.courses (category);
CREATE INDEX        IF NOT EXISTS ix_lms_ss_course_categories_type ON lms_ss.course_categories (type);
CREATE INDEX        IF NOT EXISTS ix_lms_ss_course_modules_course_id ON lms_ss.course_modules (course_id);
CREATE INDEX        IF NOT EXISTS ix_lms_ss_quiz_questions_course_id ON lms_ss.quiz_questions (course_id);
CREATE INDEX        IF NOT EXISTS ix_lms_ss_quiz_questions_module_id ON lms_ss.quiz_questions (module_id);

-- 3) foreign keys ----------------------------------------------------------------------------------------------------------------------
-- users / roles
SELECT pg_temp.add_fk('role_privileges',  'role_id',             'roles',       'id', 'fk_role_privileges_role_id',      'CASCADE');
SELECT pg_temp.add_fk('role_privileges',  'privilege_id',        'privileges',  'id', 'fk_role_privileges_privilege_id', 'CASCADE');
SELECT pg_temp.add_fk('users',            'role_id',             'roles',       'id', 'fk_users_role_id');
SELECT pg_temp.add_fk('users',            'manager_user_id',     'users',       'id', 'fk_users_manager_user_id');
SELECT pg_temp.add_fk('refresh_tokens',   'user_id',             'users',       'id', 'fk_refresh_tokens_user_id',       'CASCADE');
SELECT pg_temp.add_fk('user_notifications', 'user_id',           'users',       'id', 'fk_user_notifications_user_id',   'CASCADE');
-- courses
SELECT pg_temp.add_fk('courses',          'scorm_package_id',    'scorm_packages', 'id', 'fk_courses_scorm_package_id');
SELECT pg_temp.add_fk('course_modules',   'course_id',           'courses',     'id', 'fk_course_modules_course_id');
SELECT pg_temp.add_fk('course_modules',   'scorm_package_id',    'scorm_packages', 'id', 'fk_course_modules_scorm_package_id');
SELECT pg_temp.add_fk('quiz_questions',   'course_id',           'courses',     'id', 'fk_quiz_questions_course_id');
SELECT pg_temp.add_fk('quiz_questions',   'module_id',           'course_modules', 'id', 'fk_quiz_questions_module_id');
SELECT pg_temp.add_fk('course_announcements', 'course_id',       'courses',     'id', 'fk_course_announcements_course_id');
SELECT pg_temp.add_fk('calendar_events',  'course_id',           'courses',     'id', 'fk_calendar_events_course_id');
-- batches and learning
SELECT pg_temp.add_fk('batches',          'course_id',           'courses',     'id', 'fk_batches_course_id');
SELECT pg_temp.add_fk('batches',          'user_id',             'users',       'id', 'fk_batches_user_id');
SELECT pg_temp.add_fk('enrollments',      'user_id',             'users',       'id', 'fk_enrollments_user_id');
SELECT pg_temp.add_fk('enrollments',      'course_id',           'courses',     'id', 'fk_enrollments_course_id');
SELECT pg_temp.add_fk('enrollments',      'batch_id, user_id',   'batches',     'batch_id, user_id', 'fk_enrollments_batch_user');
SELECT pg_temp.add_fk('module_progress',  'enrollment_id',       'enrollments', 'id', 'fk_module_progress_enrollment_id', 'CASCADE');
SELECT pg_temp.add_fk('module_progress',  'module_id',           'course_modules', 'id', 'fk_module_progress_module_id');
SELECT pg_temp.add_fk('scorm_progress',   'enrollment_id',       'enrollments', 'id', 'fk_scorm_progress_enrollment_id', 'CASCADE');
SELECT pg_temp.add_fk('scorm_progress',   'package_id',          'scorm_packages', 'id', 'fk_scorm_progress_package_id');
SELECT pg_temp.add_fk('quiz_attempts',    'enrollment_id',       'enrollments', 'id', 'fk_quiz_attempts_enrollment_id', 'CASCADE');
SELECT pg_temp.add_fk('quiz_attempts',    'module_id',           'course_modules', 'id', 'fk_quiz_attempts_module_id');
SELECT pg_temp.add_fk('certificates',     'enrollment_id',       'enrollments', 'id', 'fk_certificates_enrollment_id');
SELECT pg_temp.add_fk('certificates',     'user_id',             'users',       'id', 'fk_certificates_user_id');
SELECT pg_temp.add_fk('certificates',     'certificate_templates_id', 'certificate_templates', 'id', 'fk_certificates_certificate_templates_id');
SELECT pg_temp.add_fk('course_feedback',  'enrollment_id',       'enrollments', 'id', 'fk_course_feedback_enrollment_id');
SELECT pg_temp.add_fk('course_feedback',  'user_id',             'users',       'id', 'fk_course_feedback_user_id');
-- general policy documents
SELECT pg_temp.add_fk('hr_policy_versions', 'policy_id',         'hr_policies', 'id', 'fk_hr_policy_versions_policy_id', 'CASCADE');
SELECT pg_temp.add_fk('hr_policy_versions', 'uploaded_by',       'users',       'id', 'fk_hr_policy_versions_uploaded_by');
SELECT pg_temp.add_fk('hr_policy_versions', 'approved_by',       'users',       'id', 'fk_hr_policy_versions_approved_by');
SELECT pg_temp.add_fk('hr_policies',      'current_version_id',  'hr_policy_versions', 'id', 'fk_hrpol_current_version');
SELECT pg_temp.add_fk('hr_policies',      'published_version_id', 'hr_policy_versions', 'id', 'fk_hrpol_published_version');
SELECT pg_temp.add_fk('hr_policy_workflow_history', 'policy_version_id', 'hr_policy_versions', 'id', 'fk_hr_policy_workflow_history_version_id', 'CASCADE');
SELECT pg_temp.add_fk('hr_policy_workflow_history', 'actor_id',  'users',       'id', 'fk_hr_policy_workflow_history_actor_id');
SELECT pg_temp.add_fk('hr_policy_acknowledgements', 'policy_version_id', 'hr_policy_versions', 'id', 'fk_hr_policy_acknowledgements_version_id', 'CASCADE');
SELECT pg_temp.add_fk('hr_policy_acknowledgements', 'user_id',   'users',       'id', 'fk_hr_policy_acknowledgements_user_id');

COMMIT;

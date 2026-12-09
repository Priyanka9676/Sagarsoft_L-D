-- Quiz attempts are not limited, so the attempt-limit leftovers are removed:
--   privilege enrollment.grant_attempt   "Grant Extra Quiz Attempts" (no route checks it) and its grants to roles
--   tenant_settings max_quiz_attempts    the Settings value nothing read
--   enrollments.bonus_quiz_attempts      extra attempts granted per enrolment
-- Schema `lms_ss` (KANVAS_LMS_SCHEMA); replace it if your database uses another.
-- Run it after the backend without these is deployed: the old backend still writes bonus_quiz_attempts on every
-- enrolment. Safe to re-run.
BEGIN;

DELETE FROM lms_ss.role_privileges
WHERE privilege_id IN (SELECT id FROM lms_ss.privileges WHERE code = 'enrollment.grant_attempt');
DELETE FROM lms_ss.privileges WHERE code = 'enrollment.grant_attempt';

DELETE FROM lms_ss.tenant_settings WHERE key = 'max_quiz_attempts';

ALTER TABLE lms_ss.enrollments DROP COLUMN IF EXISTS bonus_quiz_attempts;

COMMIT;

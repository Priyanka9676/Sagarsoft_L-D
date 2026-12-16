-- Course approval, team-only reports for managers, and L&D limited to creating courses.
--   1. courses get their approval columns (existing courses count as approved and stay as they are)
--   2. course.approve             -> Super Admin, Admin
--   3. report.organization.view   -> Super Admin, Admin, HR (without it a report shows only the caller's direct reports)
--   4. Manager gets Employee Training History, Learning Progress Report and report export (their team only)
--   5. L&D loses batches, enrolments, announcements, calendar management and every report (saved changes too)
-- Run it BEFORE starting the new backend. Schema `lms_ss` (KANVAS_LMS_SCHEMA); replace it if your database uses another.
-- Safe to re-run, but a re-run takes the step 5 privileges away from L&D again.
BEGIN;

ALTER TABLE lms_ss.courses
  ADD COLUMN IF NOT EXISTS approval_status       varchar(10) NOT NULL DEFAULT 'approved',
  ADD COLUMN IF NOT EXISTS approval_requested_at timestamp,
  ADD COLUMN IF NOT EXISTS approved_by           bigint,
  ADD COLUMN IF NOT EXISTS approved_at           timestamp,
  ADD COLUMN IF NOT EXISTS rejection_reason      varchar(500);

INSERT INTO lms_ss.privileges (code, name, module, description, created_at, modified_at) VALUES
  ('course.approve',           'Approve or Reject Courses', 'learning_mgmt', 'Approve or reject courses before they are published', now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
  ('report.organization.view', 'Organisation-wide Reports', 'reports',       'Reports cover every employee, not only direct reports', now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc')
ON CONFLICT (code) DO NOTHING;

INSERT INTO lms_ss.role_privileges (role_id, privilege_id, is_default, is_active, created_at, modified_at)
SELECT r.id, p.id, true, true, now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'
FROM (VALUES
  ('super_admin', 'course.approve'), ('admin', 'course.approve'),
  ('super_admin', 'report.organization.view'), ('admin', 'report.organization.view'), ('hr', 'report.organization.view'),
  ('manager', 'report.employee_history.view'), ('manager', 'report.completion.view'), ('manager', 'report.export')
) AS m(role_code, priv_code)
JOIN lms_ss.roles r ON r.code = m.role_code
JOIN lms_ss.privileges p ON p.code = m.priv_code
ON CONFLICT (role_id, privilege_id, is_default) DO NOTHING;

DELETE FROM lms_ss.role_privileges rp
USING lms_ss.roles r, lms_ss.privileges p
WHERE rp.role_id = r.id AND rp.privilege_id = p.id AND r.code = 'l_and_d'
  AND p.code IN (
    'batch.manage', 'batch.approve', 'enrollment.manage', 'announcement.manage', 'calendar.manage',
    'report.completion.view', 'report.group_training.view', 'report.category.view', 'report.feedback.view',
    'report.employee_history.view', 'report.export', 'report.reminder.send'
  );

COMMIT;

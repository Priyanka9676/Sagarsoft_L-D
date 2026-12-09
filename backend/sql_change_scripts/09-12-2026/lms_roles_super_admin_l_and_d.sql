-- Two more roles: Super Admin (super_admin) and Learning & Development (l_and_d), next to admin, hr, manager and employee.
--
-- Super Admin: every privilege, the policy module included (approval too). Roles & Privileges can still change it, but the
--              page and API keep role.manage and user.manage on it (as on Admin).
-- L&D:         runs the training: dashboard, My Learning, courses and content, batches, enrolments, announcements, the
--              calendar, every report (with export and reminders) and Employee Training History. It does not manage users,
--              roles, settings or notification templates, and does not approve batches. Edit this on Roles & Privileges.
--
-- Privileges added by a later script reach these roles only if that script names them.
-- Safe to re-run. `python -m app.setup_db` runs this file (with `tnt.` replaced by KANVAS_LMS_SCHEMA = lms_ss here).
BEGIN;

INSERT INTO tnt.roles (code, name, description, created_at, modified_at) VALUES
  ('super_admin', 'Super Admin', '', now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
  ('l_and_d',     'L&D',         '', now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc')
ON CONFLICT (code) DO NOTHING;

-- Super Admin: everything in the catalog
INSERT INTO tnt.role_privileges (tenant_id, role_id, privilege_id, is_active, granted_at, created_at, modified_at)
SELECT NULL, r.id, p.id, true, now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'
FROM tnt.roles r CROSS JOIN tnt.privileges p
WHERE r.code = 'super_admin'
ON CONFLICT (role_id, privilege_id) WHERE tenant_id IS NULL DO NOTHING;

-- L&D
INSERT INTO tnt.role_privileges (tenant_id, role_id, privilege_id, is_active, granted_at, created_at, modified_at)
SELECT NULL, r.id, p.id, true, now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'
FROM tnt.roles r
JOIN tnt.privileges p ON p.code IN (
  'dashboard.view',
  'learning.view', 'learning.launch', 'progress.write_own', 'certificate.view_own', 'feedback.submit',
  'content.view', 'certificate_template.view',
  'batch.manage', 'enrollment.manage', 'announcement.manage', 'calendar.manage',
  'report.completion.view', 'report.group_training.view', 'report.category.view', 'report.feedback.view',
  'report.export', 'report.reminder.send', 'report.employee_history.view',
  'policy.acknowledge'
)
WHERE r.code = 'l_and_d'
ON CONFLICT (role_id, privilege_id) WHERE tenant_id IS NULL DO NOTHING;

COMMIT;

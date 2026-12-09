-- Employee Training History (FR-04): the privilege to view every employee's learning record, and the roles that hold it
-- by default (Admin and HR, as every other report). Exporting a record also needs report.export, which they already hold.
-- Apply BEFORE the code is deployed. Safe to re-run.
--
-- `python -m app.setup_db` runs this file (with `tnt.` replaced by KANVAS_LMS_SCHEMA). By hand: replace `tnt.` with your
-- schema (lms_ss in this project).
BEGIN;

INSERT INTO tnt.privileges (code, name, module, description, created_at, modified_at) VALUES
  ('report.employee_history.view', 'View Employee Training History', 'reports',
   'Every employee''s training record over their tenure: view, track and export it',
   now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc')
ON CONFLICT (code) DO NOTHING;

INSERT INTO tnt.role_privileges (tenant_id, role_id, privilege_id, is_active, granted_at, created_at, modified_at)
SELECT NULL, r.id, p.id, true, now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'
FROM tnt.roles r
JOIN tnt.privileges p ON p.code = 'report.employee_history.view'
WHERE r.code IN ('admin', 'hr')
ON CONFLICT (role_id, privilege_id) WHERE tenant_id IS NULL DO NOTHING;

COMMIT;

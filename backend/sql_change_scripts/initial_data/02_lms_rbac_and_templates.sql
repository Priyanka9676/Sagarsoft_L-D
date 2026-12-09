-- Initial data for the tenant LMS API: privilege catalog, the four fixed roles, the default role -> privilege mapping and
-- the default notification templates. Recovered from app/lms/seed/seed_rbac.sql (deleted in commit 6bcd900) and checked
-- against every privilege code the routers and the tenant frontend use today (27 in total, all covered).
--
-- Run ONCE, after the LMS tables exist and BEFORE the first tenant is created: creating a tenant adds its LMS admin with
-- role 'admin' and answers 503 "LMS roles are not seeded" if these rows are missing.
-- Idempotent (ON CONFLICT DO NOTHING). The app never writes default rows (tenant_id IS NULL); per-tenant changes are
-- override rows written through the API.
--
-- Schema: `tnt`, as in this project's .env (KANVAS_LMS_SCHEMA=tnt). .env.example says `lms`; if your database uses that,
-- replace every `tnt.` below.

BEGIN;

-- 1) privileges ---------------------------------------------------------------------------------------------------
INSERT INTO tnt.privileges (code, name, module, description, created_at, modified_at) VALUES
  ('dashboard.view',               'View Dashboard',                  'dashboard',      'See the dashboard cards and recent activity',            now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
  ('learning.view',                'View My Learning',                'self_service',   'See own assigned courses and progress',                  now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
  ('learning.launch',              'Launch Courses',                  'self_service',   'Open assigned course content and take assessments',      now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
  ('progress.write_own',           'Save Own Course Progress',        'self_service',   'Save own SCORM progress',                                now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
  ('certificate.view_own',         'View Own Certificates',           'self_service',   'Download own certificates',                              now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
  ('feedback.submit',              'Submit Course Feedback',          'self_service',   'Rate a completed course',                                now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
  ('user.manage',                  'Manage Users',                    'administration', 'Create, edit, deactivate users and reset passwords',     now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
  ('role.manage',                  'Manage Roles and Privileges',     'administration', 'Adjust role privileges for the tenant',                  now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
  ('settings.manage',              'Manage LMS Settings',             'administration', 'Batch approval, quiz attempts, certificate validity, branding', now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
  ('notification_template.manage', 'Manage Notification Templates',   'administration', 'Edit e-mail templates',                                  now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
  ('notification_log.view',        'View Notification Log',           'administration', 'See the delivery log',                                   now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
  ('report.completion.view',       'View LMS Completion Report',      'reports',        'LMS completion report',                                  now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
  ('report.group_training.view',   'View Group-wise Training Data',   'reports',        'Group-wise training report',                             now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
  ('report.category.view',         'View Category-wise Participation','reports',        'Category-wise participation report',                     now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
  ('report.feedback.view',         'View Training Feedback Report',   'reports',        'Training feedback report',                               now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
  ('report.export',                'Export Reports',                  'reports',        'Export reports as CSV or XLSX',                          now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
  ('report.reminder.send',         'Send Training Reminders',         'reports',        'Send reminders for pending trainings',                   now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
  ('batch.manage',                 'Manage Batches',                  'learning_mgmt',  'Create and view batches',                                now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
  ('batch.approve',                'Approve or Reject Batches',       'learning_mgmt',  'Approve or reject pending batches',                      now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
  ('enrollment.manage',            'Manage Enrollments',              'learning_mgmt',  'View enrolments of the tenant',                          now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
  ('content.view',                 'View LMS Content',                'learning_mgmt',  'Browse assigned courses and modules',                    now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
  ('certificate_template.view',    'View Certificate Templates',      'learning_mgmt',  'View certificate templates',                             now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc')
ON CONFLICT (code) DO NOTHING;

-- 2) roles (fixed set: app/lms/enums.py RoleCode) --------------------------------------------------------------------
INSERT INTO tnt.roles (code, name, description, created_at, modified_at) VALUES
  ('employee', 'Employee', '', now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
  ('admin',    'Admin',    '', now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
  ('hr',       'HR',       '', now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
  ('manager',  'Manager',  '', now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc')
ON CONFLICT (code) DO NOTHING;

-- 3) default mapping (tenant_id IS NULL) -----------------------------------------------------------------------------
-- admin and hr hold every privilege, except the policy module, which has its own mapping
-- (01-12-2026/lms_policy_privileges.sql: HR must not get approval)
INSERT INTO tnt.role_privileges (tenant_id, role_id, privilege_id, is_active, granted_at, created_at, modified_at)
SELECT NULL, r.id, p.id, true, now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'
FROM tnt.roles r CROSS JOIN tnt.privileges p
WHERE r.code IN ('admin', 'hr') AND p.module <> 'policies'
ON CONFLICT (role_id, privilege_id) WHERE tenant_id IS NULL DO NOTHING;

-- manager and employee: Dashboard and My Learning only
INSERT INTO tnt.role_privileges (tenant_id, role_id, privilege_id, is_active, granted_at, created_at, modified_at)
SELECT NULL, r.id, p.id, true, now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'
FROM tnt.roles r CROSS JOIN tnt.privileges p
WHERE r.code IN ('manager', 'employee')
  AND p.code IN ('dashboard.view', 'learning.view', 'learning.launch', 'progress.write_own', 'certificate.view_own', 'feedback.submit')
ON CONFLICT (role_id, privilege_id) WHERE tenant_id IS NULL DO NOTHING;

-- 4) default notification templates (tenant_id IS NULL); tenants override them through the API -----------------------
-- Placeholders allowed per key are listed in app/lms/services/notifications.py (PLACEHOLDERS).
INSERT INTO tnt.notification_templates (tenant_id, template_key, name, subject, body_html, created_at, modified_at) VALUES
  (NULL, 'course_scheduled',  'Course Scheduled',  'New course assigned: {{ course_name }}',
   '<p>Hello {{ learner_name }},</p><p>You have been enrolled in <b>{{ course_name }}</b> ({{ batch_name }}). It runs from {{ start_date }} to {{ end_date }}; please complete it by {{ due_date }}.</p>',
   now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
  (NULL, 'course_completion', 'Course Completion', 'You completed {{ course_name }}',
   '<p>Hello {{ learner_name }},</p><p>Congratulations on completing <b>{{ course_name }}</b> on {{ completed_on }}. Your certificate number is {{ certificate_number }}.</p>',
   now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
  (NULL, 'training_reminder', 'Training Reminder', 'Reminder: {{ course_name }}',
   '<p>Hello {{ learner_name }},</p><p>Your training <b>{{ course_name }}</b> is still pending. Please complete it by {{ due_date }} (course ends {{ end_date }}).</p>',
   now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc')
ON CONFLICT (template_key) WHERE tenant_id IS NULL DO NOTHING;

COMMIT;

-- Tenant LMS admins are NOT seeded here: each is created with its tenant (Super Admin -> create tenant), or by hand with
--   python -m app.lms.seed.create_tenant_admin --tenant-code <CODE> --employee-code ADMIN001 --name "<Name>"

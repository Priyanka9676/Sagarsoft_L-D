-- Initial data: the privilege catalog, the six roles and each role's default privileges.
-- `python -m app.setup_db` runs this file after creating the tables (it replaces `kan.` with KANVAS_DB_SCHEMA).
-- To run it by hand, replace `kan.` with your schema (lms_ss in this project). Safe to re-run (ON CONFLICT DO NOTHING).
--
-- Default rows have is_default = true. The Roles & Privileges page writes only is_default = false rows (its own changes);
-- "Reset" deletes those, so the role falls back to what is seeded here.
-- The default notification templates are added by setup_db (app/services/notifications/catalog.py), not here.

BEGIN;

-- 1) privileges ------------------------------------------------------------------------------------------------------------------------
INSERT INTO kan.privileges (code, name, module, description, created_at, modified_at) VALUES
  ('dashboard.view',               'View Dashboard',                   'dashboard',      'See the dashboard cards and recent activity',                         now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
  ('learning.view',                'View My Learning',                 'self_service',   'See own assigned courses and progress',                               now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
  ('training_history.view',        'My Training History',              'self_service',   'See and export own training history',                                  now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
  ('calendar.view',                'Calendar',                         'self_service',   'See own sessions, examinations and deadlines',                         now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
  ('course_catalog.view',          'Course Catalog',                   'self_service',   'Search the published courses',                                         now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
  ('learning.launch',              'Launch Courses',                   'self_service',   'Open assigned course content and take assessments',                   now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
  ('progress.write_own',           'Save Own Course Progress',         'self_service',   'Save own SCORM progress',                                             now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
  ('certificate.view_own',         'View Own Certificates',            'self_service',   'Download own certificates',                                           now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
  ('feedback.submit',              'Submit Course Feedback',           'self_service',   'Rate a completed course',                                             now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
  ('user.manage',                  'Manage Users',                     'administration', 'Create, edit, deactivate users and reset passwords',                  now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
  ('role.manage',                  'Manage Roles and Privileges',      'administration', 'Adjust role privileges',                                              now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
  ('settings.manage',              'Manage LMS Settings',              'administration', 'Batch approval, certificate validity, branding, certificate templates',          now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
  ('course_category.manage',       'Course Categories',                'administration', 'Create and edit course categories',                                    now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
  ('audit_log.view',               'Audit Log',                        'administration', 'See and export what was done, by whom and when',                       now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
  ('notification_template.manage', 'Manage Notification Templates',    'administration', 'Edit notification templates, channels, recipient groups and reminder days', now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
  ('notification_log.view',        'View Notification Log',            'administration', 'See the notification history (e-mail and in-app) and resend failed e-mails', now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
  ('report.completion.view',       'View LMS Completion Report',       'reports',        'LMS completion report',                                               now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
  ('report.group_training.view',   'View Group-wise Training Data',    'reports',        'Group-wise training report',                                          now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
  ('report.category.view',         'View Category-wise Participation', 'reports',        'Category-wise participation report',                                  now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
  ('report.feedback.view',         'View Training Feedback Report',    'reports',        'Training feedback report',                                            now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
  ('report.employee_history.view', 'View Employee Training History',   'reports',        'Every employee''s training record over their tenure: view, track and export it', now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
  ('report.organization.view',     'Organisation-wide Reports',        'reports',        'Reports cover every employee, not only direct reports',               now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
  ('report.export',                'Export Reports',                   'reports',        'Export reports as CSV or XLSX',                                       now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
  ('report.reminder.send',         'Send Training Reminders',          'reports',        'Send reminders for pending trainings',                                now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
  ('batch.manage',                 'Manage Batches',                   'learning_mgmt',  'Create and view batches',                                             now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
  ('batch.approve',                'Approve or Reject Batches',        'learning_mgmt',  'Approve or reject pending batches',                                   now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
  ('course.approve',               'Approve or Reject Courses',        'learning_mgmt',  'Approve or reject courses before they are published',                 now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
  ('enrollment.request',           'Request to Enroll',                'self_service',   'Ask to be enrolled in a course',                                       now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
  ('enrollment.request.approve',   'Approve Team Requests',            'learning_mgmt',  'Approve or reject the course requests of direct reports',              now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
  ('enrollment.manage',            'Manage Enrollments',               'learning_mgmt',  'View and manage enrolments',                                          now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
  ('content.view',                 'View LMS Content',                 'learning_mgmt',  'Browse courses and modules',                                          now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
  ('announcement.manage',          'Post Course Announcements',        'learning_mgmt',  'Post announcements to the learners of a course',                      now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
  ('calendar.manage',              'Manage Calendar Events',           'learning_mgmt',  'Schedule, reschedule and cancel sessions, live classes, examinations and deadlines for courses and batches', now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
  ('policy.acknowledge',           'General Policies',                 'policies',       'Read and acknowledge general policy documents',                       now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
  ('policy.dashboard.view',        'General Policy Dashboard',         'policies',       'View the general policy dashboard and reports',                       now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
  ('policy.admin',                 'General Policy Admin',             'policies',       'Create, edit, submit, publish and archive policies',                  now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
  ('policy.approve',               'General Policy Approval',          'policies',       'Approve or reject policy versions',                                   now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc')
ON CONFLICT (code) DO NOTHING;

-- 2) roles (app/core/enums.py RoleCode) -------------------------------------------------------------------------------------------------
INSERT INTO kan.roles (code, name, description, created_at, modified_at) VALUES
  ('super_admin', 'Super Admin', '', now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
  ('admin',       'Admin',       '', now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
  ('l_and_d',     'L&D',         '', now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
  ('hr',          'HR',          '', now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
  ('manager',     'Manager',     '', now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
  ('employee',    'Employee',    '', now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc')
ON CONFLICT (code) DO NOTHING;

-- 3) default privileges of each role (is_default = true) -------------------------------------------------------------------------------
-- Super Admin: everything in the catalog.
-- Admin and HR: everything except the policy module, which has its own mapping below (HR must not approve policies),
-- and HR does not approve courses.
-- L&D: creates courses (published only after approval) and has the Self-Service screens, nothing else.
-- Manager: Self-Service, plus the training records and progress of their direct reports (no report.organization.view).
-- Employee: Dashboard and the Self-Service screens.
INSERT INTO kan.role_privileges (role_id, privilege_id, is_default, is_active, created_at, modified_at)
SELECT r.id, p.id, true, true, now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'
FROM kan.roles r CROSS JOIN kan.privileges p
WHERE r.code = 'super_admin'
   OR (r.code IN ('admin', 'hr') AND p.module <> 'policies' AND NOT (r.code = 'hr' AND p.code = 'course.approve'))
ON CONFLICT (role_id, privilege_id, is_default) DO NOTHING;

INSERT INTO kan.role_privileges (role_id, privilege_id, is_default, is_active, created_at, modified_at)
SELECT r.id, p.id, true, true, now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'
FROM (VALUES
  ('l_and_d', 'dashboard.view'),
  ('l_and_d', 'learning.view'), ('l_and_d', 'learning.launch'), ('l_and_d', 'progress.write_own'),
  ('l_and_d', 'certificate.view_own'), ('l_and_d', 'feedback.submit'),
  ('l_and_d', 'training_history.view'), ('l_and_d', 'calendar.view'), ('l_and_d', 'course_catalog.view'),
  ('l_and_d', 'content.view'), ('l_and_d', 'enrollment.request'),
  ('l_and_d', 'policy.acknowledge'),
  ('manager',  'dashboard.view'), ('manager',  'learning.view'), ('manager',  'learning.launch'), ('manager',  'progress.write_own'),
  ('manager',  'certificate.view_own'), ('manager',  'feedback.submit'),
  ('manager',  'training_history.view'), ('manager',  'calendar.view'), ('manager',  'course_catalog.view'),
  ('manager',  'report.employee_history.view'), ('manager',  'report.completion.view'), ('manager',  'report.export'),
  ('manager',  'enrollment.request'), ('manager',  'enrollment.request.approve'),
  ('employee', 'dashboard.view'), ('employee', 'learning.view'), ('employee', 'learning.launch'), ('employee', 'progress.write_own'),
  ('employee', 'certificate.view_own'), ('employee', 'feedback.submit'),
  ('employee', 'training_history.view'), ('employee', 'calendar.view'), ('employee', 'course_catalog.view'),
  ('employee', 'enrollment.request'),
  -- the policy module
  ('super_admin', 'policy.acknowledge'),
  ('admin',    'policy.acknowledge'), ('admin',   'policy.dashboard.view'), ('admin', 'policy.admin'), ('admin', 'policy.approve'),
  ('hr',       'policy.acknowledge'), ('hr',      'policy.dashboard.view'), ('hr',    'policy.admin'),
  ('manager',  'policy.acknowledge'), ('manager', 'policy.dashboard.view'), ('manager', 'policy.approve'),
  ('employee', 'policy.acknowledge')
) AS m(role_code, priv_code)
JOIN kan.roles r ON r.code = m.role_code
JOIN kan.privileges p ON p.code = m.priv_code
ON CONFLICT (role_id, privilege_id, is_default) DO NOTHING;

COMMIT;

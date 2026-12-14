-- One privilege per menu screen. Five screens shared a privilege with another and now have their own:
--   My Training History, Calendar, Course Catalog (were learning.view / content.view / calendar.manage)
--   Course Categories, Audit Log                  (were settings.manage)
-- Every role keeps exactly the screens it could open before, including changes saved on the Roles & Privileges page.
-- Run it BEFORE starting the new backend: without it nobody can open those five screens.
-- Schema `lms_ss` (KANVAS_LMS_SCHEMA); replace it if your database uses another. Safe to re-run: a privilege that
-- already exists is left alone.
BEGIN;

-- each new privilege and the old ones that opened its screen
CREATE TEMP TABLE screen_split (code text, name text, module text, description text, source text) ON COMMIT DROP;
INSERT INTO screen_split VALUES
  ('training_history.view',  'My Training History', 'self_service',   'See and export own training history',            'learning.view'),
  ('calendar.view',          'Calendar',            'self_service',   'See own sessions, examinations and deadlines',   'learning.view'),
  ('calendar.view',          'Calendar',            'self_service',   'See own sessions, examinations and deadlines',   'calendar.manage'),
  ('course_catalog.view',    'Course Catalog',      'self_service',   'Search the published courses',                   'learning.view'),
  ('course_catalog.view',    'Course Catalog',      'self_service',   'Search the published courses',                   'content.view'),
  ('course_category.manage', 'Course Categories',   'administration', 'Create and edit course categories',              'settings.manage'),
  ('audit_log.view',         'Audit Log',           'administration', 'See and export what was done, by whom and when', 'settings.manage');

DELETE FROM screen_split s WHERE EXISTS (SELECT 1 FROM lms_ss.privileges p WHERE p.code = s.code);

INSERT INTO lms_ss.privileges (code, name, module, description, created_at, modified_at)
SELECT DISTINCT code, name, module, description, now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc' FROM screen_split;

-- per role and new privilege: whether an old one was granted by default, and whether it is granted now
CREATE TEMP TABLE screen_grant ON COMMIT DROP AS
SELECT r.id AS role_id, np.id AS privilege_id,
       bool_or(COALESCE(d.is_active, false))              AS by_default,
       bool_or(COALESCE(o.is_active, d.is_active, false)) AS effective
FROM screen_split s
JOIN lms_ss.privileges np ON np.code = s.code
JOIN lms_ss.privileges op ON op.code = s.source
CROSS JOIN lms_ss.roles r
LEFT JOIN lms_ss.role_privileges d ON d.role_id = r.id AND d.privilege_id = op.id AND d.is_default
LEFT JOIN lms_ss.role_privileges o ON o.role_id = r.id AND o.privilege_id = op.id AND NOT o.is_default
GROUP BY r.id, np.id;

INSERT INTO lms_ss.role_privileges (role_id, privilege_id, is_default, is_active, created_at, modified_at)
SELECT role_id, privilege_id, true, true, now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'
FROM screen_grant WHERE by_default
ON CONFLICT (role_id, privilege_id, is_default) DO NOTHING;

-- a saved change only where the role differs from its default
INSERT INTO lms_ss.role_privileges (role_id, privilege_id, is_default, is_active, created_at, modified_at)
SELECT role_id, privilege_id, false, effective, now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'
FROM screen_grant WHERE effective <> by_default
ON CONFLICT (role_id, privilege_id, is_default) DO NOTHING;

COMMIT;

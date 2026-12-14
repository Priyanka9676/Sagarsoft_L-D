-- Course categories become Technical / Support / Management (they replace the four capability-framework types), and
-- departments get their own table. Schema `lms_ss` (KANVAS_LMS_SCHEMA); replace it if your database uses another.
-- Run it BEFORE starting the new backend. Take a backup first: the old category rows and their type / code are DELETED.
-- Safe to re-run.
BEGIN;

-- 1) the categories ----------------------------------------------------------------------------------------------------
ALTER TABLE lms_ss.courses ALTER COLUMN category TYPE varchar(200);

DO $$
BEGIN
  -- only while the table still has the old layout, so a re-run never removes categories added afterwards
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'lms_ss' AND table_name = 'course_categories' AND column_name = 'type') THEN
    DELETE FROM lms_ss.course_categories;
    ALTER TABLE lms_ss.course_categories DROP COLUMN type;
    ALTER TABLE lms_ss.course_categories DROP COLUMN IF EXISTS code;
    INSERT INTO lms_ss.course_categories (name, is_active, created_at, modified_at)
    SELECT v.name, true, now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'
    FROM (VALUES (1, 'Technical'), (2, 'Support'), (3, 'Management')) AS v(position, name)
    ORDER BY v.position;
  END IF;
END $$;

-- 2) re-tag the existing courses. CHECK THIS MAPPING AND EDIT IT BEFORE RUNNING; a single course can also be changed
--    later in the course form.
UPDATE lms_ss.courses SET category = CASE category
    WHEN 'Organization-wide'   THEN 'Support'
    WHEN 'Function-based'      THEN 'Technical'
    WHEN 'Role-based'          THEN 'Management'
    WHEN 'Industry and sector' THEN 'Technical'
  END
WHERE category IN ('Organization-wide', 'Function-based', 'Role-based', 'Industry and sector');

-- 3) the departments ---------------------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS lms_ss.departments (
  id           serial       PRIMARY KEY,
  name         varchar(120) NOT NULL UNIQUE,
  created_at   timestamp    NOT NULL DEFAULT (now() AT TIME ZONE 'utc'),
  modified_at  timestamp    NOT NULL DEFAULT (now() AT TIME ZONE 'utc'),
  created_by   bigint,
  modified_by  bigint,
  is_active    boolean      NOT NULL DEFAULT true
);

INSERT INTO lms_ss.departments (name)
SELECT v.name
FROM (VALUES (1, 'IT'), (2, 'Finance & Accounts'), (3, 'Admin & Facilities'), (4, 'System Administration'),
             (5, 'Human Resources'), (6, 'Talent Acquisition'), (7, 'PMO'), (8, 'Vendor Management'), (9, 'RPO'),
             (10, 'US Accounts')) AS v(position, name)
ORDER BY v.position
ON CONFLICT (name) DO NOTHING;

COMMIT;

-- Departments that users already have and that are not in the list. They are kept as they are until someone picks a
-- listed one for that user.
SELECT u.department, count(*) AS users
FROM lms_ss.users u
WHERE coalesce(trim(u.department), '') <> ''
  AND NOT EXISTS (SELECT 1 FROM lms_ss.departments d WHERE lower(d.name) = lower(trim(u.department)))
GROUP BY u.department
ORDER BY u.department;

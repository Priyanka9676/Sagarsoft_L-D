-- Announcements to more than a course: everyone, some roles (narrowed by department / location), chosen people.
--   1. course_announcements.course_id may be empty (only a "course" announcement has one)
--   2. new columns audience_type, audience, audience_label, priority; the announcements already there stay "course" ones
-- Run it BEFORE starting the new backend: posting and listing announcements read the new columns.
-- Schema `lms_ss` (KANVAS_LMS_SCHEMA); replace it if your database uses another. Safe to re-run.
BEGIN;

ALTER TABLE lms_ss.course_announcements ALTER COLUMN course_id DROP NOT NULL;
ALTER TABLE lms_ss.course_announcements ADD COLUMN IF NOT EXISTS audience_type  varchar(20)  NOT NULL DEFAULT 'course';
ALTER TABLE lms_ss.course_announcements ADD COLUMN IF NOT EXISTS audience       jsonb;
ALTER TABLE lms_ss.course_announcements ADD COLUMN IF NOT EXISTS audience_label varchar(300) NOT NULL DEFAULT '';
ALTER TABLE lms_ss.course_announcements ADD COLUMN IF NOT EXISTS priority       varchar(10)  NOT NULL DEFAULT 'normal';

-- the label of an announcement posted before this change is its course's name
UPDATE lms_ss.course_announcements a
   SET audience_label = c.name
  FROM lms_ss.courses c
 WHERE c.id = a.course_id AND a.audience_label = '';

COMMIT;

-- Course catalog search (Self-Service > Course Catalog, GET /lms/courses/search): the course details it searches, filters
-- and sorts by. Apply BEFORE the code is deployed. Safe to re-run.
--
-- `python -m app.setup_db` runs this file (with `kan.` replaced by KANVAS_DB_SCHEMA). To run it by hand instead, replace
-- `kan.` with your schema (lms_ss in this project).
BEGIN;

ALTER TABLE kan.courses
  ADD COLUMN IF NOT EXISTS instructor_name varchar(150),
  ADD COLUMN IF NOT EXISTS keywords        json        NOT NULL DEFAULT '[]',
  ADD COLUMN IF NOT EXISTS bands           json        NOT NULL DEFAULT '[]',
  ADD COLUMN IF NOT EXISTS grades          json        NOT NULL DEFAULT '[]',
  ADD COLUMN IF NOT EXISTS delivery_mode   varchar(30),
  ADD COLUMN IF NOT EXISTS language        varchar(40),
  ADD COLUMN IF NOT EXISTS enrollment_open boolean     NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS published_at    timestamp;

-- Courses published before this script: the approval date is the only publication date on record. The others stay NULL
-- (the catalog lists them after the dated ones when sorting by publication date).
UPDATE kan.courses SET published_at = approved_at WHERE published_at IS NULL AND approved_at IS NOT NULL;

COMMIT;

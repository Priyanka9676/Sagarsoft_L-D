-- How far each employee has got in a policy's video, so it resumes there, and when they first watched it to the end.
-- Schema `lms_ss` (KANVAS_LMS_SCHEMA); replace it if your database uses another.
-- Run it BEFORE starting the new backend (the new code selects these columns). Safe to re-run.
BEGIN;
ALTER TABLE lms_ss.hr_policy_acknowledgements ADD COLUMN IF NOT EXISTS video_position   double precision;  -- seconds
ALTER TABLE lms_ss.hr_policy_acknowledgements ADD COLUMN IF NOT EXISTS video_watched_at timestamp;
COMMIT;

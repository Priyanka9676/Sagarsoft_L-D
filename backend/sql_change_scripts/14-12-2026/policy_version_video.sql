-- A policy version can carry a video next to (or instead of) its document: the document columns become optional and
-- the video gets its own (an uploaded file, or a link), and written (hybrid) content. At least one of the two is required by the application, not by the database.
-- Schema `lms_ss` (KANVAS_LMS_SCHEMA); replace it if your database uses another.
-- Run it BEFORE starting the new backend (the new code selects the video columns). Safe to re-run.
BEGIN;
ALTER TABLE lms_ss.hr_policy_versions ALTER COLUMN original_filename DROP NOT NULL;
ALTER TABLE lms_ss.hr_policy_versions ALTER COLUMN stored_filename   DROP NOT NULL;
ALTER TABLE lms_ss.hr_policy_versions ALTER COLUMN storage_path      DROP NOT NULL;
ALTER TABLE lms_ss.hr_policy_versions ALTER COLUMN file_type         DROP NOT NULL;
ALTER TABLE lms_ss.hr_policy_versions ALTER COLUMN file_size_bytes   DROP NOT NULL;
ALTER TABLE lms_ss.hr_policy_versions ADD COLUMN IF NOT EXISTS video_filename        varchar(255);
ALTER TABLE lms_ss.hr_policy_versions ADD COLUMN IF NOT EXISTS video_stored_filename varchar(300);
ALTER TABLE lms_ss.hr_policy_versions ADD COLUMN IF NOT EXISTS video_storage_path    varchar(500);  -- relative to the hr-policy root
ALTER TABLE lms_ss.hr_policy_versions ADD COLUMN IF NOT EXISTS video_file_type       varchar(150);
ALTER TABLE lms_ss.hr_policy_versions ADD COLUMN IF NOT EXISTS video_size_bytes      bigint;
ALTER TABLE lms_ss.hr_policy_versions ADD COLUMN IF NOT EXISTS video_url             varchar(500);  -- a link, used only when there is no video file
ALTER TABLE lms_ss.hr_policy_versions ADD COLUMN IF NOT EXISTS content               text;          -- hybrid content written in the editor (HTML)
COMMIT;

-- Two columns of courses that nothing reads or writes any more:
--   cert_valid_years      replaced by cert_valid_months
--   certificate_template  the template's name; replaced by certificate_id (the template's uuid)
-- Schema `lms_ss` (KANVAS_DB_SCHEMA); replace it if your database uses another. Safe to re-run.
BEGIN;

ALTER TABLE lms_ss.courses
  DROP COLUMN IF EXISTS cert_valid_years,
  DROP COLUMN IF EXISTS certificate_template;

COMMIT;

-- New employee details filled by the bulk upload Excel: Emp Type, DOJ, L2 Manager, Client, Total Experience.
-- (L1 Manager is the existing manager_user_id; Band, Grade and Group follow from the designation and are not stored.)
-- Schema `lms_ss` (KANVAS_LMS_SCHEMA); replace it if your database uses another. Run it BEFORE starting the new backend.
-- Adds empty columns only. Safe to re-run.
BEGIN;

ALTER TABLE lms_ss.users ADD COLUMN IF NOT EXISTS emp_type varchar(20);
ALTER TABLE lms_ss.users ADD COLUMN IF NOT EXISTS date_of_joining date;
ALTER TABLE lms_ss.users ADD COLUMN IF NOT EXISTS l2_manager_user_id bigint REFERENCES lms_ss.users (id);
ALTER TABLE lms_ss.users ADD COLUMN IF NOT EXISTS client varchar(120);
ALTER TABLE lms_ss.users ADD COLUMN IF NOT EXISTS total_experience numeric(4,1);

COMMIT;

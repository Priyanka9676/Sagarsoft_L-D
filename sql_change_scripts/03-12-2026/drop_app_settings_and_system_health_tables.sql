-- App Settings and System Health are removed from the application: drops their 3 tables.
--   app_settings    the App Settings page's saved values. Sign-in now always uses the environment:
--                   KANVAS_LMS_REFRESH_TOKEN_DAYS (session length) and KANVAS_LMS_MAX_LOGIN_ATTEMPTS.
--   health_samples  System Health check history
--   incidents       System Health incidents
-- Schema `lms_ss` (KANVAS_DB_SCHEMA); replace it if your database uses another.
-- Run it after the backend without these pages is deployed: the old backend still writes to health_samples.
-- Nothing points at these tables, so no CASCADE: anything unexpected stops the script. Safe to re-run.
BEGIN;

DROP TABLE IF EXISTS lms_ss.app_settings;
DROP TABLE IF EXISTS lms_ss.health_samples;
DROP TABLE IF EXISTS lms_ss.incidents;

COMMIT;

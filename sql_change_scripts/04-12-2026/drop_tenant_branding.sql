-- The tenant "application logo" (GET/PUT /lms/branding) is removed from the application: drops its table.
--   tenant_branding  one row per tenant naming an uploaded logo file. No screen managed it any more; the logo shown
--                    everywhere (login page, workspace, default certificate) is the brand's (Admin Panel > Branding,
--                    table brands).
-- Schema `lms_ss` (KANVAS_LMS_SCHEMA); replace it if your database uses another.
-- Run it after the backend without /lms/branding is deployed: the old backend still reads this table on every sign-in.
-- Nothing points at this table, so no CASCADE: anything unexpected stops the script. Safe to re-run.
BEGIN;

DROP TABLE IF EXISTS lms_ss.tenant_branding;

COMMIT;

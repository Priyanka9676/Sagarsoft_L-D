-- General Policy Documents: Policy Number and Policy Name are unique (ignoring case) among a tenant's ACTIVE policies
-- only, so a removed policy no longer holds them. Apply after lms_hr_policy_tables.sql. Safe to re-run.
-- Schema `tnt` as in KANVAS_LMS_SCHEMA.
-- Index creation fails if two active policies already share a number or a name. This lists shared names:
--   SELECT tenant_id, lower(policy_name) AS name, count(*) FROM tnt.hr_policies WHERE is_active
--   GROUP BY 1, 2 HAVING count(*) > 1;
BEGIN;
ALTER TABLE tnt.hr_policies DROP CONSTRAINT IF EXISTS uq_hrpol_tenant_number;
CREATE UNIQUE INDEX IF NOT EXISTS ux_hrpol_active_number
  ON tnt.hr_policies (tenant_id, lower(policy_number)) WHERE is_active;
CREATE UNIQUE INDEX IF NOT EXISTS ux_hrpol_active_name
  ON tnt.hr_policies (tenant_id, lower(policy_name)) WHERE is_active;
COMMIT;

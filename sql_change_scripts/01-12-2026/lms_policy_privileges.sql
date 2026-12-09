-- General Policy Documents: the tenant switch (kan.tenants.enable_hr_policies), the four privileges (module `policies`)
-- and which roles hold them by default. The privileges take effect only for tenants with the switch on.
-- Apply BEFORE the code is deployed (the model selects the new column), after initial_data/02. Safe to re-run.
-- Schema `tnt` as in KANVAS_LMS_SCHEMA. Until Super Admin has the checkbox, enable a tenant with:
--   UPDATE kan.tenants SET enable_hr_policies = true WHERE code = '<TENANT_CODE>';
BEGIN;
ALTER TABLE kan.tenants
  ADD COLUMN IF NOT EXISTS enable_hr_policies boolean NOT NULL DEFAULT false;

INSERT INTO tnt.privileges (code, name, module, description, created_at, modified_at) VALUES
  ('policy.acknowledge',    'General Policies',               'policies', 'Read and acknowledge general policy documents',       now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
  ('policy.dashboard.view', 'General Policy Dashboard',       'policies', 'View the general policy dashboard and reports',       now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
  ('policy.admin',          'General Policy Admin',           'policies', 'Create, edit, submit, publish and archive policies', now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
  ('policy.approve',        'General Policy Approval',        'policies', 'Approve or reject policy versions',                   now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc')
ON CONFLICT (code) DO NOTHING;

INSERT INTO tnt.role_privileges (tenant_id, role_id, privilege_id, is_active, granted_at, created_at, modified_at)
SELECT NULL, r.id, p.id, true, now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'
FROM (VALUES
  ('admin',    'policy.acknowledge'), ('admin',   'policy.dashboard.view'), ('admin', 'policy.admin'), ('admin', 'policy.approve'),
  ('hr',       'policy.acknowledge'), ('hr',      'policy.dashboard.view'), ('hr',    'policy.admin'),
  ('manager',  'policy.acknowledge'), ('manager', 'policy.dashboard.view'), ('manager', 'policy.approve'),
  ('employee', 'policy.acknowledge')
) AS m(role_code, priv_code)
JOIN tnt.roles r ON r.code = m.role_code
JOIN tnt.privileges p ON p.code = m.priv_code
ON CONFLICT (role_id, privilege_id) WHERE tenant_id IS NULL DO NOTHING;
COMMIT;

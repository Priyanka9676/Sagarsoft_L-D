ALTER TABLE tnt.users
  DROP CONSTRAINT IF EXISTS uq_lms_users_email,
  DROP CONSTRAINT IF EXISTS users_employee_code_key,
  DROP CONSTRAINT IF EXISTS users_tenant_id_email_hash_key;

ALTER TABLE tnt.users
  ADD CONSTRAINT uq_users_tenant_employee_code UNIQUE (tenant_id, employee_code),
  ADD CONSTRAINT uq_users_tenant_email UNIQUE (tenant_id, email);

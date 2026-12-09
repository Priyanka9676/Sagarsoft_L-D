-- kan.tenants.certificate_id: the certificate every Kanvas catalog course of the tenant issues, chosen on Create / Edit
-- Tenant (first page, next to Branding). Holds a kan.certificate_templates.certificate_id (the uuid every version of a
-- template shares, so editing the template never needs the tenant touched). New tenants get the template marked
-- is_default = true unless another one is picked. NULL (no default template marked): the built-in default design.
-- No foreign key: certificate_id is not unique in certificate_templates (one row per version).
-- Apply BEFORE the code is deployed: the model selects the new column. Safe to re-run.
ALTER TABLE kan.tenants
  ADD COLUMN IF NOT EXISTS certificate_id uuid NULL;

-- Existing tenants start on the default template.
UPDATE kan.tenants
   SET certificate_id = (SELECT certificate_id FROM kan.certificate_templates WHERE is_default LIMIT 1)
 WHERE certificate_id IS NULL;

CREATE INDEX IF NOT EXISTS ix_tenants_certificate_id ON kan.tenants (certificate_id);

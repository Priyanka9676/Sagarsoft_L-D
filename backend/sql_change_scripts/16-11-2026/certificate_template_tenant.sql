-- Certificate templates a tenant makes in its own LMS (Admin Panel > Certificate), beside the Kanvas ones.
-- tenant_id NULL: a Kanvas template (the Kanvas Certificates page), usable by every tenant's courses - every existing row.
-- A tenant id: that tenant's own template; only that tenant's courses pick it, and no other tenant lists it. The Kanvas
-- Certificates page lists it (with its tenant) and can edit it. Names stay unique across all templates (courses name their template).
-- Apply this BEFORE the code is deployed: every certificate template query reads the column.

ALTER TABLE kan.certificate_templates
  ADD COLUMN IF NOT EXISTS tenant_id integer NULL REFERENCES kan.tenants (id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS ix_certificate_templates_tenant_id ON kan.certificate_templates (tenant_id);

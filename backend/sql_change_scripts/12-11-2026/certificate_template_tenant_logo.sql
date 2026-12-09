-- A certificate template's second logo, top-right (the Kanvas logo is top-left): an image stored like a course cover,
-- uploaded in the Certificates editor and saved by POST / PATCH /api/certificate-templates. NULL: each tenant's own LMS
-- logo is drawn there instead. The Kanvas preview, the LMS certificate and its PDF all draw it.
-- Apply this BEFORE the code is deployed: every certificate template query selects the column.

ALTER TABLE kan.certificate_templates
  ADD COLUMN IF NOT EXISTS tenant_logo varchar(80);

-- A certificate template's design, picked in the Certificates editor and saved by POST / PATCH /api/certificate-templates:
-- classic (the double border every template had so far), modern (corner waves and a gold seal) or elegant (a gold frame,
-- laurels and a serif type). The Kanvas preview, the LMS certificate and its PDF all draw it.
-- Apply this BEFORE the code is deployed: every certificate template query selects the column.

ALTER TABLE kan.certificate_templates
  ADD COLUMN IF NOT EXISTS layout varchar(12) NOT NULL DEFAULT 'classic';

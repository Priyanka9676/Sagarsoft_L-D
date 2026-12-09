-- Links a course and an issued certificate to its certificate template by id instead of by name
-- (kan.courses.certificate_template and tnt.certificates.template_name stay in place, untouched), and adds
-- kan.certificate_templates.is_active, the flag the template list reads filter on.
-- Apply this BEFORE the code is deployed: the models select these columns.
-- The new id columns are nullable and have no foreign key or NOT NULL yet: certificate_templates_fk_backfill.sql fills
-- them from the old names first, and the constraints are added in a later script once that has been checked.

ALTER TABLE kan.courses
  ADD COLUMN IF NOT EXISTS certificate_templates_id integer NULL;

ALTER TABLE tnt.certificates
  ADD COLUMN IF NOT EXISTS certificate_templates_id integer NULL;

ALTER TABLE kan.certificate_templates
  ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true;

CREATE INDEX IF NOT EXISTS ix_courses_certificate_templates_id ON kan.courses(certificate_templates_id);
CREATE INDEX IF NOT EXISTS ix_certificates_certificate_templates_id ON tnt.certificates(certificate_templates_id);

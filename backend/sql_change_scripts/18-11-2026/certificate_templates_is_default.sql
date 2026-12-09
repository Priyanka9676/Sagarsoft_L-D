-- kan.certificate_templates.is_default: marks the template the course forms pre-select in their Certificate Template
-- dropdown. Every row is false; set it to true by hand on the ONE template that should be the default, e.g.
--   UPDATE kan.certificate_templates SET is_default = true WHERE id = <id>;
-- Apply BEFORE the code is deployed: the model selects the new column. Safe to re-run.
ALTER TABLE kan.certificate_templates
  ADD COLUMN IF NOT EXISTS is_default boolean NOT NULL DEFAULT false;

-- At most one template can be the default: a second `true` is refused by the database.
CREATE UNIQUE INDEX IF NOT EXISTS ux_certificate_templates_one_default
  ON kan.certificate_templates (is_default) WHERE is_default;

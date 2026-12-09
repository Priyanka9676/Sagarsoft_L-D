-- kan.certificate_templates.is_editable is gone: every template can be edited (the default one too) as long as it is the
-- active version of its certificate; a replaced version (is_active = false) is history and no longer editable.
-- Apply AFTER the new code is deployed: the previous code still selects this column. The new code never touches it, so it
-- is safe to leave the column in place until then. Safe to re-run.
ALTER TABLE kan.certificate_templates DROP COLUMN IF EXISTS is_editable;

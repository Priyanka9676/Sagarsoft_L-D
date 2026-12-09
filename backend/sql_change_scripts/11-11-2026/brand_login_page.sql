-- The Branding editor's sign-in layout and extra wording (template, eyebrow, card title / subtitle, help text,
-- footer text, ruler), saved by POST / PUT /api/brands. NULL: never saved (the tenant app's default layout).
-- Apply this BEFORE the code is deployed: every brand query selects the column.

ALTER TABLE kan.brands
  ADD COLUMN login_page jsonb;

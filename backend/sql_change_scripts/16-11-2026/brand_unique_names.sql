-- Two brands can't share a brand name or a short name (Branding tracking sheet BR-039). Names are compared the way the
-- Branding editor compares them: trimmed, any run of spaces counted as one, any case ("Acme  Learning" = "acme learning").
-- The editor already refuses a taken name while it is typed; these indexes make the database refuse it too.
-- Apply after the frontend change; nothing in the backend code needs it to run.

-- 1) Check first: this lists brands that already share a name (with their ids). Rename them in the Branding editor
--    until it returns no rows, otherwise step 2 stops with "could not create unique index".
SELECT 'display_name' AS field, lower(btrim(regexp_replace(display_name, '\s+', ' ', 'g'))) AS name, array_agg(id ORDER BY id) AS brand_ids
FROM kan.brands
GROUP BY 2
HAVING count(*) > 1
UNION ALL
SELECT 'short_name', lower(btrim(regexp_replace(short_name, '\s+', ' ', 'g'))), array_agg(id ORDER BY id)
FROM kan.brands
GROUP BY 2
HAVING count(*) > 1;

-- 2) One brand per name.
CREATE UNIQUE INDEX IF NOT EXISTS brands_display_name_unique
  ON kan.brands (lower(btrim(regexp_replace(display_name, '\s+', ' ', 'g'))));

CREATE UNIQUE INDEX IF NOT EXISTS brands_short_name_unique
  ON kan.brands (lower(btrim(regexp_replace(short_name, '\s+', ' ', 'g'))));

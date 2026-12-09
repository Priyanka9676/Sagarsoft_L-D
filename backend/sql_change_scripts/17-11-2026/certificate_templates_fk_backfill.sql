-- Backfill kan.courses.certificate_templates_id and tnt.certificates.certificate_templates_id
-- from the old name columns (kan.courses.certificate_template, tnt.certificates.template_name).
-- Run AFTER certificate_templates_fk.sql. Safe to re-run: only rows whose id is still NULL are touched.
-- Match order: exact name, then trimmed/case-insensitive name (only if exactly ONE template matches),
-- then NULL/blank -> 'Default (no template)'. Anything else stays NULL: ids are never guessed.
-- The old name columns are not modified.
--
-- The script ends in ROLLBACK, so the first run is a dry run: read the report (5a-5d), then change the last
-- line to COMMIT and run it again.

-- 0. PRE-CHECK (read-only): case/space-insensitive duplicate template names. Review before committing.
SELECT lower(btrim(name)) AS normalised_name, count(*) AS templates, array_agg(id ORDER BY id) AS ids, array_agg(name ORDER BY id) AS names
FROM kan.certificate_templates
GROUP BY lower(btrim(name))
HAVING count(*) > 1;

BEGIN;

-- 1. The Default row must exist (created by 17-11-2026/default_brand_and_certificate_template.sql).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM kan.certificate_templates WHERE name = 'Default (no template)') THEN
    RAISE EXCEPTION 'Default (no template) is missing from kan.certificate_templates; apply default_brand_and_certificate_template.sql first';
  END IF;
END $$;

-- 2. Normalised name -> id lookup; n = how many templates share that normalised name (n > 1 is ambiguous).
CREATE TEMP TABLE tmp_template_map ON COMMIT DROP AS
SELECT lower(btrim(name)) AS norm, min(id) AS id, count(*) AS n
FROM kan.certificate_templates
GROUP BY lower(btrim(name));

---------------------------------------------------------------------------------------------------
-- 3. kan.courses  (certificate_template -> certificate_templates_id)
---------------------------------------------------------------------------------------------------
-- 3a. exact name
UPDATE kan.courses c
SET certificate_templates_id = t.id
FROM kan.certificate_templates t
WHERE c.certificate_templates_id IS NULL
  AND c.certificate_template = t.name;

-- 3b. trimmed / case-insensitive name, unambiguous only
UPDATE kan.courses c
SET certificate_templates_id = m.id
FROM tmp_template_map m
WHERE c.certificate_templates_id IS NULL
  AND btrim(coalesce(c.certificate_template, '')) <> ''
  AND lower(btrim(c.certificate_template)) = m.norm
  AND m.n = 1;

-- 3c. NULL / blank means the default template
UPDATE kan.courses c
SET certificate_templates_id = (SELECT id FROM kan.certificate_templates WHERE name = 'Default (no template)')
WHERE c.certificate_templates_id IS NULL
  AND btrim(coalesce(c.certificate_template, '')) = '';

---------------------------------------------------------------------------------------------------
-- 4. tnt.certificates  (template_name -> certificate_templates_id)
--    Uses the name each certificate was issued with, not the course's current template.
---------------------------------------------------------------------------------------------------
-- 4a. exact name
UPDATE tnt.certificates x
SET certificate_templates_id = t.id
FROM kan.certificate_templates t
WHERE x.certificate_templates_id IS NULL
  AND x.template_name = t.name;

-- 4b. trimmed / case-insensitive name, unambiguous only
UPDATE tnt.certificates x
SET certificate_templates_id = m.id
FROM tmp_template_map m
WHERE x.certificate_templates_id IS NULL
  AND btrim(coalesce(x.template_name, '')) <> ''
  AND lower(btrim(x.template_name)) = m.norm
  AND m.n = 1;

-- 4c. NULL / blank means the default template
UPDATE tnt.certificates x
SET certificate_templates_id = (SELECT id FROM kan.certificate_templates WHERE name = 'Default (no template)')
WHERE x.certificate_templates_id IS NULL
  AND btrim(coalesce(x.template_name, '')) = '';

---------------------------------------------------------------------------------------------------
-- 5. VERIFICATION (read-only; run before COMMIT)
---------------------------------------------------------------------------------------------------
-- 5a. totals: total = matched + unmatched for each table
SELECT 'kan.courses' AS tbl, count(*) AS total,
       count(certificate_templates_id) AS matched,
       count(*) - count(certificate_templates_id) AS unmatched
FROM kan.courses
UNION ALL
SELECT 'tnt.certificates', count(*), count(certificate_templates_id), count(*) - count(certificate_templates_id)
FROM tnt.certificates;

-- 5b. unmatched values still NULL (need a manual decision): which name, how many rows, and why
SELECT 'kan.courses' AS tbl, c.certificate_template AS old_name, count(*) AS rows,
       CASE WHEN EXISTS (SELECT 1 FROM tmp_template_map m WHERE m.norm = lower(btrim(c.certificate_template)) AND m.n > 1)
            THEN 'ambiguous (case/space duplicates)' ELSE 'no template with this name' END AS reason
FROM kan.courses c
WHERE c.certificate_templates_id IS NULL
GROUP BY c.certificate_template
UNION ALL
SELECT 'tnt.certificates', x.template_name, count(*),
       CASE WHEN EXISTS (SELECT 1 FROM tmp_template_map m WHERE m.norm = lower(btrim(x.template_name)) AND m.n > 1)
            THEN 'ambiguous (case/space duplicates)' ELSE 'no template with this name' END
FROM tnt.certificates x
WHERE x.certificate_templates_id IS NULL
GROUP BY x.template_name
ORDER BY 1, 3 DESC;

-- 5c. any row whose linked template name differs from the old name beyond trim/case (expect 0 rows)
SELECT 'kan.courses' AS tbl, c.id, c.certificate_template AS old_name, t.name AS linked_name
FROM kan.courses c JOIN kan.certificate_templates t ON t.id = c.certificate_templates_id
WHERE btrim(coalesce(c.certificate_template, '')) <> ''
  AND lower(btrim(c.certificate_template)) <> lower(btrim(t.name))
UNION ALL
SELECT 'tnt.certificates', x.id, x.template_name, t.name
FROM tnt.certificates x JOIN kan.certificate_templates t ON t.id = x.certificate_templates_id
WHERE btrim(coalesce(x.template_name, '')) <> ''
  AND lower(btrim(x.template_name)) <> lower(btrim(t.name));

-- 5d. rows matched only by normalisation, not exactly (informational: trailing spaces / case variants)
SELECT 'kan.courses' AS tbl, c.id, c.certificate_template AS old_name, t.name AS linked_name
FROM kan.courses c JOIN kan.certificate_templates t ON t.id = c.certificate_templates_id
WHERE btrim(coalesce(c.certificate_template, '')) <> '' AND c.certificate_template <> t.name
UNION ALL
SELECT 'tnt.certificates', x.id, x.template_name, t.name
FROM tnt.certificates x JOIN kan.certificate_templates t ON t.id = x.certificate_templates_id
WHERE btrim(coalesce(x.template_name, '')) <> '' AND x.template_name <> t.name;

-- Dry run by default. After reviewing 5a-5d, replace ROLLBACK with COMMIT and run again.
ROLLBACK;
-- COMMIT;

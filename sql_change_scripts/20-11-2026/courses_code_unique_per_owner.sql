-- kan.courses.code: unique per owner instead of unique across the whole table.
-- A course a tenant authors in its own LMS (tenant_creator_id set) needs a code no other course OF THAT TENANT has; Kanvas's
-- own courses (tenant_creator_id NULL) stay unique among themselves. Two tenants, or a tenant and Kanvas, may now share a code.
-- NULLS NOT DISTINCT makes the NULL owner of Kanvas's courses compare equal, so the Super Admin side still gets its
-- "code already in use" 409. Needs PostgreSQL 15 or later (SHOW server_version;).
-- The old constraint came from the model's unique=True, so it is courses_code_key. Safe to re-run.
-- Apply BEFORE the code is deployed.
ALTER TABLE kan.courses DROP CONSTRAINT IF EXISTS courses_code_key;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'uq_courses_owner_code' AND conrelid = 'kan.courses'::regclass) THEN
    ALTER TABLE kan.courses
      ADD CONSTRAINT uq_courses_owner_code UNIQUE NULLS NOT DISTINCT (tenant_creator_id, code);
  END IF;
END $$;

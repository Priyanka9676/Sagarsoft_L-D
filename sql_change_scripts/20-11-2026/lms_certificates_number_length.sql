-- tnt.certificates.number: varchar(40) -> varchar(80).
-- A Kanvas-side number is KAN-<tenant code>-<tenant id>-<yyyymm>-<certificate id>. With a tenant code of up to 40
-- characters (kan.tenants.code) that is 73 characters at the very most, so the code is no longer cut to fit 40.
-- Widening a varchar is a catalog-only change in PostgreSQL (no table rewrite) and keeps the unique constraint on number.
-- Apply BEFORE the code is deployed: longer numbers would otherwise fail to insert. Safe to re-run.
ALTER TABLE tnt.certificates
  ALTER COLUMN number TYPE varchar(80);

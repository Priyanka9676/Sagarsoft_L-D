# 09-12-2026: one schema, one organisation, one base for every table

For a database created by the **earlier** code (tenant_id columns, `tenants`, `status` columns, encrypted e-mail columns).
A **new** database needs none of this: `python -m app.setup_db` creates the tables and seeds the roles.

Nothing here has been run. Take a backup, then run the three files **in order**, each as a whole in one session
(`psql -f file.sql`, or paste the whole file into your SQL client). Each runs in one transaction, so a failure changes nothing,
and each can be re-run. They name the schema `lms_ss`; replace it if yours is different.

| # | File | What it does |
|---|------|--------------|
| 1 | `single_schema_01_prepare.sql` | Checks the data (one tenant, e-mails, duplicate codes), renames `tenant_settings` to `settings`, adds / renames the audit columns on every table (`is_active`, `created_at`, `modified_at`, `created_by`, `modified_by`), folds `status` into `is_active`, sets `is_default` (was `tenant_id IS NULL`) and `certificate_templates.is_current`, normalises e-mails. Drops nothing. |
| 2 | `single_schema_02_drop_tenant.sql` | Drops `tenants`, `tenant_courses`, every `tenant_id`, `email_enc` / `email_hash`, the `status` columns, the old course columns (price, type, lms_course_id, approval fields, tenant flags), `role_privileges.granted_at / granted_by`; widens the role / privilege ids to bigint. **Destructive.** |
| 3 | `single_schema_03_constraints.sql` | Recreates the unique constraints, indexes and one-column foreign keys without tenant_id. |

Things to know before step 1:

- **One organisation only.** Step 1 stops if `tenants` or `users` hold more than one tenant.
- **E-mails** stay in the plain `users.email` column (trimmed, lower-cased). An address that exists only encrypted (`email_enc` with `email`
  empty) cannot be decrypted in SQL; step 1 stops and counts them. Decrypt those with the old key first.
- **Courses that were not approved** (`approval_status` other than `approved`) become inactive; the approval flow no longer exists.
- **Brands:** the app uses the first active brand. If you have more than one, set `is_active = false` on the others.
- The dated scripts in the other folders describe the old design and are history; do not run them on a new database.

After step 3, `python -m app.setup_db` is only needed to refresh the roles and privileges (idempotent), and to add the
default notification templates if they are missing.

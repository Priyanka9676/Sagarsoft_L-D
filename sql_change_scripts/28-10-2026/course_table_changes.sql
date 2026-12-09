-- for tenant specific course creation
ALTER TABLE kan.courses
  ADD COLUMN is_tenant_creation boolean NOT NULL DEFAULT false,
  ADD COLUMN tenant_creator_id  integer REFERENCES kan.tenants(id);

-- for default completion message
ALTER TABLE kan.courses
  ALTER COLUMN completion_message
  SET DEFAULT 'Great job! You have completed this course.';
-- General Policy Documents tables of the tenant LMS. Apply BEFORE the code is deployed. Safe to re-run.
-- Schema `tnt` as in KANVAS_LMS_SCHEMA; replace `tnt.` if your database uses another.
BEGIN;
CREATE TABLE IF NOT EXISTS tnt.hr_policies (
  id                   bigserial PRIMARY KEY,
  tenant_id            integer      NOT NULL REFERENCES kan.tenants(id),
  policy_number        varchar(60)  NOT NULL,
  policy_name          varchar(200) NOT NULL,
  category             varchar(100),
  department           varchar(150),          -- NULL = all departments
  location             varchar(150),          -- NULL = all locations
  description          text,
  is_mandatory         boolean      NOT NULL DEFAULT false,
  current_version_id   bigint,                -- latest uploaded version
  published_version_id bigint,                -- live version
  created_at  timestamp NOT NULL DEFAULT (now() AT TIME ZONE 'utc'),
  modified_at timestamp NOT NULL DEFAULT (now() AT TIME ZONE 'utc'),
  created_by  integer,
  updated_by  integer,
  is_active   boolean   NOT NULL DEFAULT true, -- false = soft deleted
  CONSTRAINT uq_hrpol_tenant_id     UNIQUE (tenant_id, id),
  CONSTRAINT uq_hrpol_tenant_number UNIQUE (tenant_id, policy_number)
);

CREATE TABLE IF NOT EXISTS tnt.hr_policy_versions (
  id                bigserial PRIMARY KEY,
  tenant_id         integer      NOT NULL REFERENCES kan.tenants(id),
  policy_id         bigint       NOT NULL,
  version_number    varchar(20)  NOT NULL,
  status            varchar(20)  NOT NULL DEFAULT 'draft'
      CHECK (status IN ('draft','pending_review','approved','published','archived')),
  author            varchar(150),
  effective_date    date,
  expiry_date       date,
  original_filename varchar(255) NOT NULL,
  stored_filename   varchar(300) NOT NULL,
  storage_path      varchar(500) NOT NULL,    -- relative to the hr-policy root, '/' separated
  file_type         varchar(150) NOT NULL,
  file_size_bytes   bigint       NOT NULL,
  uploaded_by       bigint       NOT NULL,
  uploaded_at       timestamp    NOT NULL DEFAULT (now() AT TIME ZONE 'utc'),
  approved_by       bigint,
  approval_date     timestamp,
  publish_date      timestamp,
  rejection_reason  text,
  created_at  timestamp NOT NULL DEFAULT (now() AT TIME ZONE 'utc'),
  modified_at timestamp NOT NULL DEFAULT (now() AT TIME ZONE 'utc'),
  created_by  integer,
  updated_by  integer,
  is_active   boolean   NOT NULL DEFAULT true,
  CONSTRAINT uq_hrver_tenant_id        UNIQUE (tenant_id, id),
  CONSTRAINT uq_hrver_tenant_policy_id UNIQUE (tenant_id, policy_id, id),
  CONSTRAINT uq_hrver_number           UNIQUE (tenant_id, policy_id, version_number),
  FOREIGN KEY (tenant_id, policy_id)   REFERENCES tnt.hr_policies (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, uploaded_by) REFERENCES tnt.users (tenant_id, id),
  FOREIGN KEY (tenant_id, approved_by) REFERENCES tnt.users (tenant_id, id)
);
CREATE INDEX IF NOT EXISTS ix_hrver_status ON tnt.hr_policy_versions (tenant_id, status);

-- a policy can only point at its own versions
ALTER TABLE tnt.hr_policies DROP CONSTRAINT IF EXISTS fk_hrpol_current_version;
ALTER TABLE tnt.hr_policies ADD CONSTRAINT fk_hrpol_current_version
  FOREIGN KEY (tenant_id, id, current_version_id) REFERENCES tnt.hr_policy_versions (tenant_id, policy_id, id);
ALTER TABLE tnt.hr_policies DROP CONSTRAINT IF EXISTS fk_hrpol_published_version;
ALTER TABLE tnt.hr_policies ADD CONSTRAINT fk_hrpol_published_version
  FOREIGN KEY (tenant_id, id, published_version_id) REFERENCES tnt.hr_policy_versions (tenant_id, policy_id, id);

CREATE TABLE IF NOT EXISTS tnt.hr_policy_workflow_history (
  id                bigserial PRIMARY KEY,
  tenant_id         integer     NOT NULL REFERENCES kan.tenants(id),
  policy_version_id bigint      NOT NULL,
  action            varchar(30) NOT NULL
      CHECK (action IN ('created','submitted','approved','rejected','published','archived','soft_deleted','restored','reminder_sent')),
  old_status        varchar(20),
  new_status        varchar(20),
  comment           text,
  actor_id          bigint      NOT NULL,
  created_at  timestamp NOT NULL DEFAULT (now() AT TIME ZONE 'utc'),
  modified_at timestamp NOT NULL DEFAULT (now() AT TIME ZONE 'utc'),
  created_by  integer,
  updated_by  integer,
  is_active   boolean   NOT NULL DEFAULT true,
  FOREIGN KEY (tenant_id, policy_version_id) REFERENCES tnt.hr_policy_versions (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, actor_id)          REFERENCES tnt.users (tenant_id, id)
);
CREATE INDEX IF NOT EXISTS ix_hrhist_version ON tnt.hr_policy_workflow_history (tenant_id, policy_version_id, created_at);

CREATE TABLE IF NOT EXISTS tnt.hr_policy_acknowledgements (
  id                bigserial PRIMARY KEY,
  tenant_id         integer NOT NULL REFERENCES kan.tenants(id),
  policy_version_id bigint  NOT NULL,
  user_id           bigint  NOT NULL,
  viewed_at         timestamp,
  acknowledged_at   timestamp,
  ip_address        varchar(45),
  user_agent        varchar(500),
  created_at  timestamp NOT NULL DEFAULT (now() AT TIME ZONE 'utc'),
  modified_at timestamp NOT NULL DEFAULT (now() AT TIME ZONE 'utc'),
  created_by  integer,
  updated_by  integer,
  is_active   boolean   NOT NULL DEFAULT true,
  CONSTRAINT uq_hrack UNIQUE (tenant_id, policy_version_id, user_id),
  FOREIGN KEY (tenant_id, policy_version_id) REFERENCES tnt.hr_policy_versions (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, user_id)           REFERENCES tnt.users (tenant_id, id)
);
CREATE INDEX IF NOT EXISTS ix_hrack_user ON tnt.hr_policy_acknowledgements (tenant_id, user_id);
COMMIT;

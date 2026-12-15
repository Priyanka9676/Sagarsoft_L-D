-- Master lists of the grades and bands a course can be meant for. Schema `lms_ss` (KANVAS_LMS_SCHEMA); replace it if
-- your database uses another. Run it BEFORE starting the new backend. Adds two empty tables only. Safe to re-run.
BEGIN;

CREATE TABLE IF NOT EXISTS lms_ss.grades (
  id           serial       PRIMARY KEY,
  name         varchar(30)  NOT NULL UNIQUE,
  created_at   timestamp    NOT NULL DEFAULT (now() AT TIME ZONE 'utc'),
  modified_at  timestamp    NOT NULL DEFAULT (now() AT TIME ZONE 'utc'),
  created_by   bigint,
  modified_by  bigint,
  is_active    boolean      NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS lms_ss.bands (
  id           serial       PRIMARY KEY,
  name         varchar(30)  NOT NULL UNIQUE,
  created_at   timestamp    NOT NULL DEFAULT (now() AT TIME ZONE 'utc'),
  modified_at  timestamp    NOT NULL DEFAULT (now() AT TIME ZONE 'utc'),
  created_by   bigint,
  modified_by  bigint,
  is_active    boolean      NOT NULL DEFAULT true
);

COMMIT;

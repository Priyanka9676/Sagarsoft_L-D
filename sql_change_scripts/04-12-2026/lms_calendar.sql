-- Calendar: scheduled training sessions, live classes, examinations and assignment deadlines per course (or batch), each
-- user's time zone, and the privilege to manage events. Apply BEFORE the code is deployed. Safe to re-run.
--
-- `python -m app.setup_db` runs this file (with `kan.` / `tnt.` replaced by KANVAS_DB_SCHEMA / KANVAS_LMS_SCHEMA) and then
-- adds the default rows of the four new notification types (calendar_event_*). To run it by hand instead, replace `tnt.`
-- and `kan.` with your schemas (lms_ss for both in this project).
BEGIN;

-- 1) the time zone each user sees times in; NULL = the organisation's ---------------------------------------------------
ALTER TABLE tnt.users ADD COLUMN IF NOT EXISTS time_zone varchar(64);

-- 2) the events ---------------------------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tnt.calendar_events (
  id                 bigserial    PRIMARY KEY,
  tenant_id          integer      NOT NULL,
  course_id          integer      NOT NULL,
  batch_id           uuid,                        -- NULL = every batch of the course
  event_type         varchar(30)  NOT NULL,       -- training_session | live_class | examination | assignment_deadline
  title              varchar(200) NOT NULL,
  description        text,
  location           varchar(200),
  meeting_url        varchar(500),
  starts_at          timestamp    NOT NULL,       -- UTC
  ends_at            timestamp,                   -- UTC; NULL for a deadline
  status             varchar(12)  NOT NULL DEFAULT 'scheduled',  -- scheduled | cancelled
  reschedule_count   integer      NOT NULL DEFAULT 0,
  previous_starts_at timestamp,                   -- the start before the last reschedule
  cancel_reason      varchar(500),
  cancelled_at       timestamp,
  cancelled_by       bigint,
  created_at         timestamp    NOT NULL DEFAULT (now() AT TIME ZONE 'utc'),
  modified_at        timestamp    NOT NULL DEFAULT (now() AT TIME ZONE 'utc'),
  created_by         integer,
  updated_by         integer,
  is_active          boolean      NOT NULL DEFAULT true,
  CONSTRAINT ck_calendar_events_span CHECK (ends_at IS NULL OR ends_at > starts_at),
  FOREIGN KEY (tenant_id, course_id) REFERENCES kan.tenant_courses (tenant_id, course_id)
);
CREATE INDEX IF NOT EXISTS ix_calendar_tenant_start ON tnt.calendar_events (tenant_id, starts_at);
CREATE INDEX IF NOT EXISTS ix_calendar_course ON tnt.calendar_events (tenant_id, course_id, starts_at);

-- 3) privilege: create, update, reschedule and cancel events (admin and HR by default; grant it to instructors' roles) --
INSERT INTO tnt.privileges (code, name, module, description, created_at, modified_at) VALUES
  ('calendar.manage', 'Manage Calendar Events', 'learning_mgmt',
   'Schedule, reschedule and cancel sessions, live classes, examinations and deadlines for courses and batches',
   now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc')
ON CONFLICT (code) DO NOTHING;

INSERT INTO tnt.role_privileges (tenant_id, role_id, privilege_id, is_active, granted_at, created_at, modified_at)
SELECT NULL, r.id, p.id, true, now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'
FROM tnt.roles r JOIN tnt.privileges p ON p.code = 'calendar.manage'
WHERE r.code IN ('admin', 'hr')
ON CONFLICT (role_id, privilege_id) WHERE tenant_id IS NULL DO NOTHING;

COMMIT;

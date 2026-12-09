-- Notifications: in-app inbox, per-type delivery settings (channels, recipient groups, reminder days), the history of
-- both channels, and course announcements. Apply BEFORE the code is deployed. Safe to re-run.
--
-- `python -m app.setup_db` runs this file (with `kan.` / `tnt.` replaced by KANVAS_DB_SCHEMA / KANVAS_LMS_SCHEMA) and
-- then adds the default row of every notification type from app/lms/services/notifications/catalog.py. To run it by hand
-- instead, replace `tnt.` and `kan.` with your schemas (lms_ss for both in this project).
BEGIN;

-- 1) notification_templates: one row per notification type; the new columns NULL = the built-in default --------------
ALTER TABLE tnt.notification_templates
  ADD COLUMN IF NOT EXISTS inapp_title      varchar(200),
  ADD COLUMN IF NOT EXISTS inapp_body       text,
  ADD COLUMN IF NOT EXISTS email_enabled    boolean,
  ADD COLUMN IF NOT EXISTS inapp_enabled    boolean,
  ADD COLUMN IF NOT EXISTS recipient_groups jsonb,
  ADD COLUMN IF NOT EXISTS reminder_days    jsonb;

-- 2) notification_log: the history of both channels, and the e-mail outbox ------------------------------------------
ALTER TABLE tnt.notification_log
  ADD COLUMN IF NOT EXISTS channel         varchar(10) NOT NULL DEFAULT 'email',
  ADD COLUMN IF NOT EXISTS notification_id bigint,
  ADD COLUMN IF NOT EXISTS dedupe_key      varchar(160),
  ADD COLUMN IF NOT EXISTS context         jsonb,
  ADD COLUMN IF NOT EXISTS attempts        integer NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS ix_notif_recipient ON tnt.notification_log (tenant_id, recipient_user_id);
CREATE UNIQUE INDEX IF NOT EXISTS ux_notif_dedupe
  ON tnt.notification_log (tenant_id, recipient_user_id, channel, dedupe_key) WHERE dedupe_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_notif_pending ON tnt.notification_log (status, modified_at) WHERE status = 'pending';

-- 3) the in-app inbox ------------------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tnt.user_notifications (
  id          bigserial    PRIMARY KEY,
  tenant_id   integer      NOT NULL,
  user_id     bigint       NOT NULL,
  event_type  varchar(60)  NOT NULL,
  title       varchar(200) NOT NULL,
  message     text         NOT NULL,
  link        varchar(300),
  entity_type varchar(40),
  entity_id   varchar(60),
  is_read     boolean      NOT NULL DEFAULT false,
  read_at     timestamp,
  created_at  timestamp    NOT NULL DEFAULT (now() AT TIME ZONE 'utc'),
  modified_at timestamp    NOT NULL DEFAULT (now() AT TIME ZONE 'utc'),
  created_by  integer,
  updated_by  integer,
  is_active   boolean      NOT NULL DEFAULT true,  -- false = dismissed / withdrawn
  FOREIGN KEY (tenant_id, user_id) REFERENCES tnt.users (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS ix_unotif_user_time ON tnt.user_notifications (tenant_id, user_id, created_at);
CREATE INDEX IF NOT EXISTS ix_unotif_user_unread
  ON tnt.user_notifications (tenant_id, user_id) WHERE is_read = false AND is_active = true;
CREATE INDEX IF NOT EXISTS ix_unotif_entity ON tnt.user_notifications (tenant_id, entity_type, entity_id);

-- 4) course announcements --------------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tnt.course_announcements (
  id              bigserial    PRIMARY KEY,
  tenant_id       integer      NOT NULL,
  course_id       integer      NOT NULL,
  batch_id        uuid,                       -- NULL = every batch of the course
  title           varchar(200) NOT NULL,
  message         text         NOT NULL,
  recipient_count integer      NOT NULL DEFAULT 0,
  created_at      timestamp    NOT NULL DEFAULT (now() AT TIME ZONE 'utc'),
  modified_at     timestamp    NOT NULL DEFAULT (now() AT TIME ZONE 'utc'),
  created_by      integer,
  updated_by      integer,
  is_active       boolean      NOT NULL DEFAULT true,  -- false = withdrawn
  FOREIGN KEY (tenant_id, course_id) REFERENCES kan.tenant_courses (tenant_id, course_id)
);
CREATE INDEX IF NOT EXISTS ix_announce_course ON tnt.course_announcements (tenant_id, course_id, created_at);

-- 5) the two original types got clearer keys (their placeholders are all still allowed) ------------------------------
UPDATE tnt.notification_templates t SET template_key = 'course_enrolled', name = 'Course Enrollment'
 WHERE t.template_key = 'course_scheduled'
   AND NOT EXISTS (SELECT 1 FROM tnt.notification_templates x
                    WHERE x.template_key = 'course_enrolled' AND x.tenant_id IS NOT DISTINCT FROM t.tenant_id);
UPDATE tnt.notification_templates t SET template_key = 'certificate_issued', name = 'Certificate Issued'
 WHERE t.template_key = 'course_completion'
   AND NOT EXISTS (SELECT 1 FROM tnt.notification_templates x
                    WHERE x.template_key = 'certificate_issued' AND x.tenant_id IS NOT DISTINCT FROM t.tenant_id);
UPDATE tnt.notification_log SET event_type = 'course_enrolled', template_key = 'course_enrolled'
 WHERE event_type = 'course_scheduled';
UPDATE tnt.notification_log SET event_type = 'certificate_issued', template_key = 'certificate_issued'
 WHERE event_type = 'course_completion';

-- 6) privileges ------------------------------------------------------------------------------------------------------
INSERT INTO tnt.privileges (code, name, module, description, created_at, modified_at) VALUES
  ('announcement.manage', 'Post Course Announcements', 'learning_mgmt', 'Post announcements to the learners of a course',
   now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc')
ON CONFLICT (code) DO NOTHING;
UPDATE tnt.privileges SET description = 'Edit notification templates, channels, recipient groups and reminder days'
 WHERE code = 'notification_template.manage';
UPDATE tnt.privileges SET description = 'See the notification history (e-mail and in-app) and resend failed e-mails'
 WHERE code = 'notification_log.view';

INSERT INTO tnt.role_privileges (tenant_id, role_id, privilege_id, is_active, granted_at, created_at, modified_at)
SELECT NULL, r.id, p.id, true, now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'
FROM tnt.roles r JOIN tnt.privileges p ON p.code = 'announcement.manage'
WHERE r.code IN ('admin', 'hr')
ON CONFLICT (role_id, privilege_id) WHERE tenant_id IS NULL DO NOTHING;

COMMIT;

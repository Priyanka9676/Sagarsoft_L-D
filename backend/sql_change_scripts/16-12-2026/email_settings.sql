-- Admin Panel > Email Settings (Brevo API or SMTP). One table, one row; nothing else changes.
-- Run it BEFORE starting the new backend. Schema `lms_ss` (KANVAS_DB_SCHEMA); replace it if your database uses another.
-- Safe to re-run.
BEGIN;

CREATE TABLE IF NOT EXISTS lms_ss.email_settings (
  id             integer      PRIMARY KEY,
  provider       varchar(10)  NOT NULL,
  brevo_api_key  text,
  sender_email   varchar(254),
  sender_name    varchar(120),
  smtp_host      varchar(253),
  smtp_port      integer      NOT NULL DEFAULT 587,
  smtp_username  varchar(254),
  smtp_password  text,
  smtp_from      varchar(254),
  smtp_starttls  boolean      NOT NULL DEFAULT true,
  created_at     timestamp    NOT NULL DEFAULT (now() AT TIME ZONE 'utc'),
  modified_at    timestamp    NOT NULL DEFAULT (now() AT TIME ZONE 'utc'),
  created_by     bigint,
  modified_by    bigint,
  is_active      boolean      NOT NULL DEFAULT true
);

COMMIT;

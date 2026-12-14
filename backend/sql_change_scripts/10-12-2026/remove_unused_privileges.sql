-- Removes privileges that no longer do anything, so they leave the Roles & Privileges page:
--   ticket.create, ticket.view_own, ticket.queue.view, ticket.manage   (the Helpdesk and Ticket Queue are removed)
--   certificate_template.view   (no screen or route checks it; certificate templates use settings.manage / content.view)
-- Only privilege rows and their grants to roles are deleted. The old ticket tables are left alone: see
-- 08-12-2026/drop_helpdesk.sql for dropping them.
-- Schema `lms_ss` (KANVAS_LMS_SCHEMA); replace it if your database uses another. Safe to re-run.
BEGIN;

DELETE FROM lms_ss.role_privileges
WHERE privilege_id IN (SELECT id FROM lms_ss.privileges
                       WHERE code IN ('ticket.create', 'ticket.view_own', 'ticket.queue.view', 'ticket.manage',
                                      'certificate_template.view'));
DELETE FROM lms_ss.privileges
WHERE code IN ('ticket.create', 'ticket.view_own', 'ticket.queue.view', 'ticket.manage', 'certificate_template.view');

COMMIT;

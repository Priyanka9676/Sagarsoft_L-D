-- The Helpdesk (raise tickets) and the Ticket Queue are removed:
--   privileges ticket.create, ticket.view_own, ticket.queue.view, ticket.manage and their grants to roles
--   tables ticket_attachments, ticket_history, tickets (every ticket, its history and its attachment records)
-- Attachment files stay on disk in the old KANVAS_LMS_TICKET_UPLOAD_ROOT folder (default lms-uploads/): delete that
-- folder by hand once the tables are dropped.
-- Schema `lms_ss` (KANVAS_LMS_SCHEMA); replace it if your database uses another.
-- Run it after the backend without the Helpdesk is deployed. Safe to re-run.
BEGIN;

DELETE FROM lms_ss.role_privileges
WHERE privilege_id IN (SELECT id FROM lms_ss.privileges
                       WHERE code IN ('ticket.create', 'ticket.view_own', 'ticket.queue.view', 'ticket.manage'));
DELETE FROM lms_ss.privileges
WHERE code IN ('ticket.create', 'ticket.view_own', 'ticket.queue.view', 'ticket.manage');

DROP TABLE IF EXISTS lms_ss.ticket_attachments;
DROP TABLE IF EXISTS lms_ss.ticket_history;
DROP TABLE IF EXISTS lms_ss.tickets;

COMMIT;

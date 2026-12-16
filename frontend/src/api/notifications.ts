import { buildPath, del, downloadFile, get, patch, post, put, type Query } from './client'
import type {
  InboxFilter, InboxItem, InboxPage, NotificationConfig, NotificationLogItem, NotificationLogSummary,
  EmailSettings, EmailSettingsInput, NotificationPreview, NotificationTestResult, NotificationType, NotificationTypeUpdate, Paged,
} from './types'

/**
 * Notifications: the signed-in user's inbox (the bell), the per-type settings (admins) and the history.
 * {param} placeholders are filled by buildPath.
 */
export const notificationPaths = {
  MY_NOTIFICATIONS: '/lms/notifications/me',
  MY_NOTIFICATIONS_UNREAD_COUNT: '/lms/notifications/me/unread-count',
  MY_NOTIFICATIONS_READ_ALL: '/lms/notifications/me/read-all',
  MY_NOTIFICATION: '/lms/notifications/me/{id}',
  NOTIFICATION_TYPES: '/lms/notifications/types',
  NOTIFICATION_TYPE: '/lms/notifications/types/{eventType}',
  NOTIFICATION_TYPE_RESET: '/lms/notifications/types/{eventType}/reset',
  NOTIFICATION_TYPE_PREVIEW: '/lms/notifications/types/{eventType}/preview',
  NOTIFICATION_TYPE_TEST: '/lms/notifications/types/{eventType}/test',
  NOTIFICATION_LOGS: '/lms/notifications/logs',
  NOTIFICATION_LOGS_SUMMARY: '/lms/notifications/logs/summary',
  NOTIFICATION_LOGS_EXPORT: '/lms/notifications/logs/export',
  NOTIFICATION_LOG_RESEND: '/lms/notifications/logs/{id}/resend',
  EMAIL_SETTINGS: '/lms/notifications/email-settings',
  EMAIL_SETTINGS_TEST: '/lms/notifications/email-settings/test',
} as const
const P = notificationPaths

// ---- my notifications (every signed-in user) ----
export const listMyNotifications = (query: { status?: InboxFilter; eventType?: string; page?: number; pageSize?: number }, signal?: AbortSignal) =>
  get<InboxPage>(P.MY_NOTIFICATIONS, { query, signal })
export const getUnreadCount = (signal?: AbortSignal) => get<{ unreadCount: number }>(P.MY_NOTIFICATIONS_UNREAD_COUNT, { signal })
export const setNotificationRead = (id: number, isRead: boolean) =>
  patch<InboxItem>(buildPath(P.MY_NOTIFICATION, { id }), { body: { isRead } })
export const markAllNotificationsRead = () => post<{ updated: number; unreadCount: number }>(P.MY_NOTIFICATIONS_READ_ALL)
export const dismissNotification = (id: number) => del(buildPath(P.MY_NOTIFICATION, { id }))

// ---- how e-mail is sent (settings.manage) ----
export const getEmailSettings = (signal?: AbortSignal) => get<EmailSettings>(P.EMAIL_SETTINGS, { signal })
export const saveEmailSettings = (body: EmailSettingsInput) => put<EmailSettings>(P.EMAIL_SETTINGS, { body })
export const sendTestEmail = (to: string) =>
  post<{ status: string; error: string | null }>(P.EMAIL_SETTINGS_TEST, { body: { to } })

// ---- settings per notification type (notification_template.manage) ----
export const getNotificationConfig = (signal?: AbortSignal) => get<NotificationConfig>(P.NOTIFICATION_TYPES, { signal })
/** Only the fields sent change. */
export const updateNotificationType = (eventType: string, body: NotificationTypeUpdate) =>
  put<NotificationType>(buildPath(P.NOTIFICATION_TYPE, { eventType }), { body })
export const resetNotificationType = (eventType: string) => post<NotificationType>(buildPath(P.NOTIFICATION_TYPE_RESET, { eventType }))
/** The texts given (else the saved ones) rendered with sample values; nothing is saved or sent. */
export const previewNotificationType = (eventType: string, body: Partial<Pick<NotificationType, 'subject' | 'bodyHtml' | 'inappTitle' | 'inappBody'>>) =>
  post<NotificationPreview>(buildPath(P.NOTIFICATION_TYPE_PREVIEW, { eventType }), { body })
/** Sends the saved texts, with sample values, to the caller's inbox and e-mail. */
export const testNotificationType = (eventType: string) => post<NotificationTestResult>(buildPath(P.NOTIFICATION_TYPE_TEST, { eventType }))

// ---- history (notification_log.view) ----
export const listNotificationLogs = (query: Query, signal?: AbortSignal) =>
  get<Paged<NotificationLogItem>>(P.NOTIFICATION_LOGS, { query, signal })
export const getNotificationLogSummary = (query: Query, signal?: AbortSignal) =>
  get<NotificationLogSummary>(P.NOTIFICATION_LOGS_SUMMARY, { query, signal })
export const exportNotificationLogs = (query: Query, format: 'xlsx' | 'csv') =>
  downloadFile(P.NOTIFICATION_LOGS_EXPORT, { ...query, format }, `notification-history.${format}`)
/** Queues a failed or skipped e-mail again (also needs notification_template.manage). */
export const resendNotification = (id: number) => post<NotificationLogItem>(buildPath(P.NOTIFICATION_LOG_RESEND, { id }))

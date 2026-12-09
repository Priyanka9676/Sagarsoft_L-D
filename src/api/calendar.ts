import { buildPath, get, post, put } from './client'
import type { CalendarEvent, CalendarEventInput, CalendarEventList, CalendarEventSaved, CalendarEventUpdate } from './types'

/**
 * The calendar: every signed-in user's own (scope `mine`) and the organisation's for instructors and administrators
 * (scope `manage`, calendar.manage), who also schedule, update, reschedule and cancel events.
 */
export const calendarPaths = {
  CALENDAR_EVENTS: '/lms/calendar/events',
  CALENDAR_EVENT: '/lms/calendar/events/{id}',
  CALENDAR_EVENT_CANCEL: '/lms/calendar/events/{id}/cancel',
} as const
const P = calendarPaths

export interface CalendarQuery {
  /** ISO instants; the range is [start, end), 100 days at the most */
  start: string
  end: string
  scope: 'mine' | 'manage'
  courseId?: number | string
  batchId?: string
  includeCancelled?: boolean
}

export const listCalendarEvents = (query: CalendarQuery, signal?: AbortSignal) =>
  get<CalendarEventList>(P.CALENDAR_EVENTS, { query: { ...query }, signal })
export const getCalendarEvent = (id: number, signal?: AbortSignal) => get<CalendarEvent>(buildPath(P.CALENDAR_EVENT, { id }), { signal })
export const createCalendarEvent = (body: CalendarEventInput) => post<CalendarEventSaved>(P.CALENDAR_EVENTS, { body })
/** A different start or end reschedules it; the learners are told either way. */
export const updateCalendarEvent = (id: number, body: CalendarEventUpdate) =>
  put<CalendarEventSaved>(buildPath(P.CALENDAR_EVENT, { id }), { body })
export const cancelCalendarEvent = (id: number, reason: string | null) =>
  post<CalendarEventSaved>(buildPath(P.CALENDAR_EVENT_CANCEL, { id }), { body: { reason } })

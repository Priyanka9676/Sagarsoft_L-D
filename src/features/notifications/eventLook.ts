import type { LucideIcon } from 'lucide-react'
import { AlarmClock, Award, BellRing, CalendarClock, CalendarPlus, CalendarSync, CalendarX, ClipboardCheck, Megaphone, PencilLine, RefreshCw, UserPlus } from 'lucide-react'

/**
 * The look of each notification type, shared by the bell, My Notifications and Notification Settings. A type the server
 * adds later still works: it falls back to the bell and a neutral colour.
 */
export const TYPE_ICONS: Record<string, LucideIcon> = {
  course_enrolled: UserPlus,
  class_upcoming: CalendarClock,
  assessment_deadline: AlarmClock,
  assignment_submitted: ClipboardCheck,
  course_announcement: Megaphone,
  course_updated: RefreshCw,
  certificate_issued: Award,
  training_reminder: BellRing,
  calendar_event_scheduled: CalendarPlus,
  calendar_event_rescheduled: CalendarSync,
  calendar_event_updated: PencilLine,
  calendar_event_cancelled: CalendarX,
}
export const typeIcon = (eventType: string): LucideIcon => TYPE_ICONS[eventType] ?? BellRing

export type TypeTone = 'blue' | 'amber' | 'violet' | 'green' | 'slate'
/** Same families as the settings groups: things that happen (blue), reminders (amber), sent by the team (violet). */
const TYPE_TONES: Record<string, TypeTone> = {
  course_enrolled: 'blue',
  assignment_submitted: 'blue',
  course_updated: 'blue',
  certificate_issued: 'green',
  class_upcoming: 'amber',
  assessment_deadline: 'amber',
  course_announcement: 'violet',
  training_reminder: 'violet',
  calendar_event_scheduled: 'blue',
  calendar_event_rescheduled: 'amber',
  calendar_event_updated: 'blue',
  calendar_event_cancelled: 'amber',
}
export const typeTone = (eventType: string): TypeTone => TYPE_TONES[eventType] ?? 'slate'

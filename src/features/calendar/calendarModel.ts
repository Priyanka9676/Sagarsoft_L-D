import type { LucideIcon } from 'lucide-react'
import { FileClock, Flag, NotebookPen, Presentation, Video } from 'lucide-react'
import type { CalendarEvent, CalendarEventType } from '../../api/types'
import { dayjs, dayStart, inZone, nowIn, weekStart, type Dayjs } from './zone'

export type CalendarView = 'month' | 'week' | 'day'
export const VIEWS: { value: CalendarView; label: string }[] = [
  { value: 'month', label: 'Month' },
  { value: 'week', label: 'Week' },
  { value: 'day', label: 'Day' },
]

/** Label, colour (a `cal-type-*` class) and icon of each event type, the same on every view and in the legend. */
export const TYPE_META: Record<CalendarEventType, { label: string; short: string; icon: LucideIcon }> = {
  training_session: { label: 'Training Session', short: 'Session', icon: Presentation },
  live_class: { label: 'Live Class', short: 'Live class', icon: Video },
  examination: { label: 'Examination', short: 'Exam', icon: NotebookPen },
  assignment_deadline: { label: 'Assignment Deadline', short: 'Assignment due', icon: FileClock },
  course_deadline: { label: 'Course Completion Deadline', short: 'Course due', icon: Flag },
}
export const TYPE_ORDER = Object.keys(TYPE_META) as CalendarEventType[]
/** What an instructor can schedule: completion deadlines come from the batches. */
export const SCHEDULABLE = TYPE_ORDER.filter((t) => t !== 'course_deadline') as Exclude<CalendarEventType, 'course_deadline'>[]
export const isDeadlineType = (t: CalendarEventType) => t === 'assignment_deadline' || t === 'course_deadline'

/** The day `n` days after `key` (YYYY-MM-DD), by the calendar, so a daylight-saving change never shifts it. */
export const addDays = (key: string, n: number) => dayjs.utc(key).add(n, 'day').format('YYYY-MM-DD')

export interface Range {
  /** the days shown, in order */
  days: string[]
  /** the API range: midnight of the first day to midnight after the last, in the zone */
  start: string
  end: string
  title: string
}

/** The days a view shows around `anchor` (YYYY-MM-DD), and its heading. Weeks start on Monday. */
export function rangeFor(view: CalendarView, anchor: string, zone: string): Range {
  const a = dayjs.utc(anchor)
  let first: string
  let count: number
  let title: string
  if (view === 'month') {
    first = weekStart(a.startOf('month')).format('YYYY-MM-DD')
    count = 42
    title = a.format('MMMM YYYY')
  } else if (view === 'week') {
    first = weekStart(a).format('YYYY-MM-DD')
    count = 7
    const last = dayjs.utc(addDays(first, 6))
    const from = dayjs.utc(first)
    title = from.month() === last.month()
      ? `${from.format('D')} – ${last.format('D MMM YYYY')}`
      : from.year() === last.year() ? `${from.format('D MMM')} – ${last.format('D MMM YYYY')}` : `${from.format('D MMM YYYY')} – ${last.format('D MMM YYYY')}`
  } else {
    first = anchor
    count = 1
    title = a.format('dddd, D MMMM YYYY')
  }
  const days = Array.from({ length: count }, (_, i) => addDays(first, i))
  return {
    days,
    start: dayStart(days[0], zone).toISOString(),
    end: dayStart(addDays(days[days.length - 1], 1), zone).toISOString(),
    title,
  }
}

/** The anchor one view-length before or after. */
export function shift(view: CalendarView, anchor: string, dir: -1 | 1): string {
  if (view === 'month') return dayjs.utc(anchor).startOf('month').add(dir, 'month').format('YYYY-MM-DD')
  return addDays(anchor, dir * (view === 'week' ? 7 : 1))
}

export const todayKey = (zone: string) => nowIn(zone).format('YYYY-MM-DD')

/** An entry placed in the user's zone. A deadline is a moment: drawn as a short block from its time. */
export interface Placed {
  ev: CalendarEvent
  start: Dayjs
  end: Dayjs
  allDay: boolean
  moment: boolean
}

const MOMENT_MINUTES = 30

export function place(events: CalendarEvent[], zone: string): Placed[] {
  return events.flatMap((ev): Placed[] => {
    if (ev.allDay && ev.date) {
      const start = dayStart(ev.date, zone)
      return [{ ev, start, end: dayStart(addDays(ev.date, 1), zone), allDay: true, moment: false }]
    }
    if (!ev.startsAt) return []
    const start = inZone(ev.startsAt, zone)
    const end = ev.endsAt ? inZone(ev.endsAt, zone) : start.add(MOMENT_MINUTES, 'minute')
    return [{ ev, start, end, allDay: false, moment: !ev.endsAt }]
  })
}

/** The entries on one day (they overlap it); all-day ones first, then by start. */
export function onDay(placed: Placed[], day: string, zone: string): Placed[] {
  const from = dayStart(day, zone).valueOf()
  const to = dayStart(addDays(day, 1), zone).valueOf()
  return placed
    .filter((p) => (p.moment ? p.start.valueOf() >= from && p.start.valueOf() < to : p.start.valueOf() < to && p.end.valueOf() > from))
    .sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.start.valueOf() - b.start.valueOf() || a.ev.title.localeCompare(b.ev.title))
}

/** A timed entry's box in a day column: minutes from midnight, and which of how many side-by-side lanes. */
export interface Box { p: Placed; top: number; bottom: number; lane: number; lanes: number }

/** Lays out one day's timed entries: overlapping ones share the width, side by side. */
export function layoutDay(entries: Placed[], day: string, zone: string): Box[] {
  const midnight = dayStart(day, zone).valueOf()
  const minutes = (ms: number) => Math.max(0, Math.min(24 * 60, (ms - midnight) / 60000))
  const boxes: Box[] = entries
    .filter((p) => !p.allDay)
    .map((p) => {
      const top = minutes(p.start.valueOf())
      return { p, top, bottom: Math.max(top + 20, minutes(p.end.valueOf())), lane: 0, lanes: 1 }
    })
    .sort((a, b) => a.top - b.top || b.bottom - a.bottom)
  let cluster: Box[] = []
  let clusterEnd = -1
  const close = () => {
    const lanes = Math.max(1, ...cluster.map((b) => b.lane + 1))
    for (const b of cluster) b.lanes = lanes
    cluster = []
  }
  for (const box of boxes) {
    if (box.top >= clusterEnd && cluster.length) close()
    const used = new Set(cluster.filter((b) => b.bottom > box.top).map((b) => b.lane))
    let lane = 0
    while (used.has(lane)) lane += 1
    box.lane = lane
    cluster.push(box)
    clusterEnd = Math.max(clusterEnd, box.bottom)
  }
  if (cluster.length) close()
  return boxes
}

/** "15:00 – 16:30", "Due 18:00" or "All day", as the user's zone reads it. */
export function timeText(p: Placed): string {
  if (p.allDay) return 'All day'
  if (p.moment) return `Due ${p.start.format('HH:mm')}`
  const sameDay = p.start.format('YYYY-MM-DD') === p.end.format('YYYY-MM-DD')
  return sameDay ? `${p.start.format('HH:mm')} – ${p.end.format('HH:mm')}` : `${p.start.format('D MMM HH:mm')} – ${p.end.format('D MMM HH:mm')}`
}

/** The event is over (nothing to cancel or reschedule). */
export const isOver = (ev: CalendarEvent, zone: string) => {
  const last = ev.endsAt ?? ev.startsAt
  return !!last && inZone(last, zone).valueOf() <= nowIn(zone).valueOf()
}

import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Button, Segmented, Switch, Tooltip } from 'antd'
import { Select } from '../../components/ui/Select'
import { CalendarPlus, ChevronLeft, ChevronRight, Globe } from 'lucide-react'
import { getCalendarEvent, listCalendarEvents } from '../../api/calendar'
import { listCourses } from '../../api/learning'
import type { CalendarEvent, Course } from '../../api/types'
import { useAuth } from '../../auth/AuthContext'
import { P } from '../../auth/privileges'
import { ListCard } from '../../components/ui/ListCard'
import { ErrorBlock } from '../../components/ui/State'
import { useNotify } from '../../hooks/useNotify'
import { useQuery } from '../../hooks/useQuery'
import { MonthView, TimeGridView } from './CalendarViews'
import { TYPE_META, TYPE_ORDER, VIEWS, place, rangeFor, shift, todayKey, type CalendarView, type Placed } from './calendarModel'
import { CancelEventModal, EventDetailsModal, EventFormModal, notifiedText } from './EventModals'
import { dayjs, useTimeZone, zoneLabel } from './zone'
import './calendar.css'

const courseList = (r: Course[] | { items: Course[] } | undefined): Course[] => (Array.isArray(r) ? r : r?.items ?? [])
const isView = (v: string | null): v is CalendarView => v === 'month' || v === 'week' || v === 'day'
const isDay = (v: string | null): v is string => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v) && dayjs.utc(v).isValid()

type Dialog =
  | { kind: 'details'; ev: CalendarEvent }
  | { kind: 'form'; ev?: CalendarEvent; day?: string; hour?: number }
  | { kind: 'cancel'; ev: CalendarEvent }
  | null

/**
 * The calendar: training sessions, live classes, examinations, assignment deadlines and course completion deadlines,
 * by month, week or day, in the user's time zone. Everyone sees their own; instructors and administrators
 * (calendar.manage) also see every event of the organisation and schedule, edit, reschedule and cancel them.
 * The view, the day and an open event live in the address (?view=week&date=2026-12-05&event=12), so notifications link here.
 */
export default function CalendarPage() {
  const { has } = useAuth()
  const canManage = has(P.calendarManage)
  const zone = useTimeZone()
  const today = todayKey(zone)
  const notify = useNotify()
  const [params, setParams] = useSearchParams()
  const view: CalendarView = isView(params.get('view')) ? (params.get('view') as CalendarView) : 'month'
  const anchor = isDay(params.get('date')) ? params.get('date')! : today
  const scope: 'mine' | 'manage' = canManage && params.get('scope') !== 'mine' ? 'manage' : 'mine'
  const courseId = params.get('courseId') ?? ''
  const showCancelled = params.get('cancelled') !== '0'
  const eventParam = Number(params.get('event')) || null

  const set = (patch: Record<string, string | null>) =>
    setParams((prev) => {
      const next = new URLSearchParams(prev)
      for (const [k, v] of Object.entries(patch)) {
        if (v === null || v === '') next.delete(k)
        else next.set(k, v)
      }
      return next
    }, { replace: true })

  const range = useMemo(() => rangeFor(view, anchor, zone), [view, anchor, zone])
  const query = { start: range.start, end: range.end, scope, courseId: courseId || undefined, includeCancelled: showCancelled }
  const { data, loading, error, refetch } = useQuery((signal) => listCalendarEvents(query, signal), JSON.stringify(query))
  const courses = useQuery(listCourses, 'courses', canManage)
  const courseOptions = courseList(courses.data).map((c) => ({ value: String(c.id), label: c.name }))
  const placed = useMemo(() => place(data?.items ?? [], zone), [data, zone])
  const [chosen, setChosen] = useState<Dialog>(null)

  // a link to one event (?event=12, from a notification) opens it: from the loaded range, else read on its own
  const linkedInRange = eventParam && data ? data.items.find((e) => e.id === eventParam) : undefined
  const linkedAlone = useQuery(
    (signal) => getCalendarEvent(eventParam!, signal), `calendar-event-${eventParam}`, !!eventParam && !!data && !linkedInRange,
  )
  const linked = linkedInRange ?? linkedAlone.data
  const dialog: Dialog = chosen ?? (eventParam && linked ? { kind: 'details', ev: linked } : null)
  const setDialog = setChosen

  const close = () => { setDialog(null); if (eventParam) set({ event: null }) }
  const open = (p: Placed) => setDialog({ kind: 'details', ev: p.ev })
  const onSlot = canManage ? (day: string, hour?: number) => {
    if (day < today || (day === today && hour !== undefined && hour < dayjs().tz(zone).hour())) return
    setDialog({ kind: 'form', day, hour })
  } : undefined

  const counts = useMemo(() => {
    const c = new Map<string, number>()
    for (const e of data?.items ?? []) if (e.status !== 'cancelled') c.set(e.eventType, (c.get(e.eventType) ?? 0) + 1)
    return c
  }, [data])

  return (
    <ListCard className="cal-page">
      <div className="cal-toolbar">
        <div className="cal-toolbar-left">
          <Button onClick={() => set({ date: null })}>Today</Button>
          <div className="cal-nav">
            <Button type="text" aria-label="Previous" icon={<ChevronLeft size={18} />} onClick={() => set({ date: shift(view, anchor, -1) })} />
            <Button type="text" aria-label="Next" icon={<ChevronRight size={18} />} onClick={() => set({ date: shift(view, anchor, 1) })} />
          </div>
          <div className="cal-heading">
            <h2 className="cal-title" aria-live="polite">{range.title}</h2>
            <Tooltip title="Change it under your name, top right: Time Zone">
              <span className="cal-zone"><Globe size={12} aria-hidden="true" /> {zoneLabel(zone)}</span>
            </Tooltip>
          </div>
        </div>
        <div className="cal-toolbar-right">
          <Segmented aria-label="View" options={VIEWS} value={view} onChange={(v) => set({ view: v === 'month' ? null : String(v) })} />
          {canManage && (
            <Button type="primary" icon={<CalendarPlus size={16} />} onClick={() => setDialog({ kind: 'form' })}>New Event</Button>
          )}
        </div>
      </div>

      <div className="cal-filters">
        {canManage && (
          <Segmented
            size="small"
            aria-label="Whose calendar"
            options={[{ value: 'manage', label: 'All events' }, { value: 'mine', label: 'My calendar' }]}
            value={scope}
            onChange={(v) => set({ scope: v === 'manage' ? null : 'mine' })}
          />
        )}
        {canManage && scope === 'manage' && (
          <Select
            size="small"
            aria-label="Course"
            allowClear
            showSearch
            optionFilterProp="label"
            placeholder="All courses"
            style={{ width: 200 }}
            loading={courses.loading}
            value={courseId || undefined}
            options={courseOptions}
            onChange={(v) => set({ courseId: v ?? null })}
          />
        )}
        <label className="cal-switch">
          <Switch size="small" checked={showCancelled} onChange={(on) => set({ cancelled: on ? null : '0' })} aria-label="Show cancelled" />
          Show cancelled
        </label>
        <div className="cal-legend" aria-label="Event types">
          {TYPE_ORDER.map((t) => (
            <span key={t} className={`cal-legend-item cal-type-${t}`}>
              <span className="cal-legend-dot" aria-hidden="true" />
              {TYPE_META[t].label}
              {!!counts.get(t) && <span className="cal-legend-count">{counts.get(t)}</span>}
            </span>
          ))}
        </div>
      </div>

      {error && !data ? (
        <ErrorBlock error={error} onRetry={refetch} />
      ) : (
        <div className={`cal-body${loading ? ' is-loading' : ''}`} aria-busy={loading}>
          {view === 'month' ? (
            <MonthView
              days={range.days} placed={placed} zone={zone} today={today} onOpen={open} onSlot={onSlot}
              month={dayjs.utc(anchor).month()} onMore={(day) => set({ view: 'day', date: day })}
            />
          ) : (
            <TimeGridView key={view} days={range.days} placed={placed} zone={zone} today={today} onOpen={open} onSlot={onSlot} />
          )}
          {!loading && data && data.items.length === 0 && (
            <p className="cal-empty">
              {scope === 'manage' ? 'Nothing scheduled in this period.' : 'Nothing on your calendar in this period.'}
            </p>
          )}
        </div>
      )}

      {dialog?.kind === 'details' && (
        <EventDetailsModal
          ev={dialog.ev}
          zone={zone}
          canManage={canManage}
          onClose={close}
          onEdit={() => setDialog({ kind: 'form', ev: dialog.ev })}
          onCancel={() => setDialog({ kind: 'cancel', ev: dialog.ev })}
        />
      )}
      {dialog?.kind === 'form' && (
        <EventFormModal
          ev={dialog.ev}
          zone={zone}
          courses={courseOptions}
          defaults={{ courseId: courseId || undefined, day: dialog.day, hour: dialog.hour }}
          onClose={close}
          onSaved={(saved, kind) => {
            close()
            const title = kind === 'created' ? 'Event scheduled' : kind === 'rescheduled' ? 'Event rescheduled' : 'Event updated'
            notify.success(title, kind === 'updated' && saved.notified === 0 ? undefined : notifiedText(saved.notified))
            refetch()
          }}
        />
      )}
      {dialog?.kind === 'cancel' && (
        <CancelEventModal
          ev={dialog.ev}
          zone={zone}
          onClose={() => setDialog({ kind: 'details', ev: dialog.ev })}
          onCancelled={(saved) => {
            close()
            notify.success('Event cancelled', notifiedText(saved.notified))
            refetch()
          }}
        />
      )}
    </ListCard>
  )
}

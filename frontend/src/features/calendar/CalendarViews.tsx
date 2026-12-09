import { useEffect, useRef } from 'react'
import { dayjs } from './zone'
import { TYPE_META, layoutDay, onDay, timeText, type Placed } from './calendarModel'

const HOUR_PX = 48
const MONTH_CHIPS = 3
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

interface ViewProps {
  days: string[]
  placed: Placed[]
  zone: string
  today: string
  onOpen: (p: Placed) => void
  /** managers: a click on an empty slot starts a new event there ("YYYY-MM-DD" and, in the time grid, the hour) */
  onSlot?: (day: string, hour?: number) => void
}

function ariaFor(p: Placed) {
  const status = p.ev.status === 'cancelled' ? ', cancelled' : ''
  return `${TYPE_META[p.ev.eventType].label}: ${p.ev.title}, ${p.start.format('D MMMM')} ${timeText(p)}${status}`
}

/** One entry as a coloured chip (month view, all-day row). */
function Chip({ p, onOpen, showTime = true }: { p: Placed; onOpen: (p: Placed) => void; showTime?: boolean }) {
  const Icon = TYPE_META[p.ev.eventType].icon
  return (
    <button
      type="button"
      className={`cal-chip cal-type-${p.ev.eventType}${p.ev.status === 'cancelled' ? ' is-cancelled' : ''}${p.allDay ? ' is-allday' : ''}`}
      onClick={(e) => { e.stopPropagation(); onOpen(p) }}
      aria-label={ariaFor(p)}
      title={`${p.ev.title} · ${timeText(p)}`}
    >
      <Icon size={12} aria-hidden="true" className="cal-chip-icon" />
      {showTime && !p.allDay && <span className="cal-chip-time">{p.start.format('HH:mm')}</span>}
      <span className="cal-chip-title">{p.ev.title}</span>
    </button>
  )
}

/** Six weeks, Monday first; up to three entries a day, then "+N more" (opens that day). */
export function MonthView({ days, placed, zone, today, onOpen, onSlot, month, onMore }: ViewProps & { month: number; onMore: (day: string) => void }) {
  return (
    <div className="cal-month" role="grid" aria-label="Month">
      <div className="cal-month-head" role="row">
        {WEEKDAYS.map((d) => <div key={d} className="cal-month-weekday" role="columnheader">{d}</div>)}
      </div>
      <div className="cal-month-body">
        {Array.from({ length: days.length / 7 }, (_, w) => (
          <div key={w} className="cal-month-week" role="row">
            {days.slice(w * 7, w * 7 + 7).map((day) => {
              const entries = onDay(placed, day, zone)
              const d = dayjs.utc(day)
              const outside = d.month() !== month
              return (
                <div
                  key={day}
                  role="gridcell"
                  aria-label={d.format('dddd D MMMM')}
                  className={`cal-month-cell${outside ? ' is-outside' : ''}${day === today ? ' is-today' : ''}${onSlot ? ' is-clickable' : ''}`}
                  onClick={onSlot ? () => onSlot(day) : undefined}
                >
                  <div className="cal-month-date">
                    <button type="button" className="cal-day-link" onClick={(e) => { e.stopPropagation(); onMore(day) }} aria-label={`Open ${d.format('D MMMM')}`}>
                      {d.date() === 1 ? d.format('D MMM') : d.date()}
                    </button>
                  </div>
                  <div className="cal-month-entries">
                    {entries.slice(0, MONTH_CHIPS).map((p) => <Chip key={p.ev.key} p={p} onOpen={onOpen} />)}
                    {entries.length > MONTH_CHIPS && (
                      <button type="button" className="cal-more" onClick={(e) => { e.stopPropagation(); onMore(day) }}>
                        +{entries.length - MONTH_CHIPS} more
                      </button>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        ))}
      </div>
    </div>
  )
}

/** The week or day view: an all-day row, then the hours with the timed entries side by side where they overlap. */
export function TimeGridView({ days, placed, zone, today, onOpen, onSlot }: ViewProps) {
  const scroller = useRef<HTMLDivElement>(null)
  useEffect(() => {
    // open at the working day (07:30), not at midnight
    if (scroller.current) scroller.current.scrollTop = HOUR_PX * 7.5
  }, [])
  const now = dayjs().tz(zone)
  const nowMinutes = now.hour() * 60 + now.minute()
  const perDay = days.map((day) => ({ day, entries: onDay(placed, day, zone) }))
  const hasAllDay = perDay.some((d) => d.entries.some((p) => p.allDay))

  return (
    <div className={`cal-grid${days.length === 1 ? ' is-day' : ''}`} style={{ ['--cal-days' as string]: days.length }}>
      <div className="cal-grid-head">
        <div className="cal-grid-gutter" />
        {days.map((day) => {
          const d = dayjs.utc(day)
          return (
            <div key={day} className={`cal-grid-dayhead${day === today ? ' is-today' : ''}`}>
              <span className="cal-grid-weekday">{d.format('ddd')}</span>
              <span className="cal-grid-daynum">{d.date()}</span>
            </div>
          )
        })}
      </div>
      {hasAllDay && (
        <div className="cal-grid-allday">
          <div className="cal-grid-gutter cal-grid-gutter-label">All day</div>
          {perDay.map(({ day, entries }) => (
            <div key={day} className="cal-grid-allday-cell">
              {entries.filter((p) => p.allDay).map((p) => <Chip key={p.ev.key} p={p} onOpen={onOpen} showTime={false} />)}
            </div>
          ))}
        </div>
      )}
      <div className="cal-grid-scroll" ref={scroller}>
        <div className="cal-grid-body" style={{ height: HOUR_PX * 24 }}>
          <div className="cal-grid-gutter cal-grid-hours">
            {Array.from({ length: 24 }, (_, h) => (
              <div key={h} className="cal-grid-hour-label" style={{ top: h * HOUR_PX }}>{h === 0 ? '' : `${String(h).padStart(2, '0')}:00`}</div>
            ))}
          </div>
          {perDay.map(({ day, entries }) => (
            <div key={day} className={`cal-grid-col${day === today ? ' is-today' : ''}`} data-day={day}>
              {Array.from({ length: 24 }, (_, h) => (
                <div
                  key={h}
                  className={`cal-grid-slot${onSlot ? ' is-clickable' : ''}`}
                  style={{ top: h * HOUR_PX, height: HOUR_PX }}
                  onClick={onSlot ? () => onSlot(day, h) : undefined}
                  aria-hidden="true"
                />
              ))}
              {layoutDay(entries, day, zone).map(({ p, top, bottom, lane, lanes }) => {
                const Icon = TYPE_META[p.ev.eventType].icon
                const height = ((bottom - top) / 60) * HOUR_PX
                return (
                  <button
                    key={p.ev.key}
                    type="button"
                    className={`cal-block cal-type-${p.ev.eventType}${p.ev.status === 'cancelled' ? ' is-cancelled' : ''}${p.moment ? ' is-moment' : ''}`}
                    style={{ top: (top / 60) * HOUR_PX, height: Math.max(height, 20), left: `calc(${(lane / lanes) * 100}% + 2px)`, width: `calc(${100 / lanes}% - 4px)` }}
                    onClick={() => onOpen(p)}
                    aria-label={ariaFor(p)}
                  >
                    <span className="cal-block-title"><Icon size={12} aria-hidden="true" /> {p.ev.title}</span>
                    {height >= 34 && <span className="cal-block-time">{timeText(p)}</span>}
                    {height >= 52 && <span className="cal-block-course">{p.ev.courseName}</span>}
                  </button>
                )
              })}
              {day === today && <div className="cal-now" style={{ top: (nowMinutes / 60) * HOUR_PX }} aria-hidden="true" />}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

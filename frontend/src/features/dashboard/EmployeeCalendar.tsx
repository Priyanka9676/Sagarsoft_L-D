import { useState } from 'react'
import { Link } from 'react-router-dom'
import dayjs from 'dayjs'
import { BookPlus, CheckCircle2, ChevronLeft, ChevronRight, Flag } from 'lucide-react'
import type { MyLearningItem } from '../../api/types'
import { learningTabPath } from '../self-service/learningTabs'
import { dueOf, stateOf } from './employeeCourses'
import { MyCourses } from './MyCourses'

const KINDS = {
  assigned: { label: 'Assigned', icon: BookPlus },
  due: { label: 'Last day', icon: Flag },
  completed: { label: 'Completed', icon: CheckCircle2 },
} as const

type Kind = keyof typeof KINDS
interface Mark { key: string; kind: Kind; day: string; item: MyLearningItem }

const WEEKDAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']

const keyOf = (date: string | dayjs.Dayjs) => dayjs(date).format('YYYY-MM-DD')

/** What happened, or will happen, to each course and on which day. A finished course has no last day to watch. */
function marksOf(items: MyLearningItem[]): Mark[] {
  return items.flatMap((item) => {
    const dates: [Kind, string | null | undefined][] = [
      ['assigned', item.assignedAt],
      ['due', item.status === 'completed' ? null : dueOf(item)],
      ['completed', item.completedAt],
    ]
    return dates.flatMap(([kind, date]) => (date ? [{ key: `${kind}-${item.enrollmentId}`, kind, day: keyOf(date), item }] : []))
  })
}

/**
 * Two cards of the dashboard grid: a month calendar with the courses of the picked day beside it, and the table of
 * courses. Picking a course in the table shows the day it was assigned in the calendar.
 */
export function EmployeeCalendar({ items, listed }: { items: MyLearningItem[]; listed: MyLearningItem[] }) {
  const [month, setMonth] = useState(() => dayjs().startOf('month'))
  const [picked, setPicked] = useState<string | null>(null)
  const marks = marksOf(items)
  const today = keyOf(dayjs())

  // the picked day; else today, the next day with something on it, or the last one of the month
  const monthKey = month.format('YYYY-MM')
  const busy = marks.map((m) => m.day).filter((d) => d.startsWith(monthKey)).sort()
  const selected = picked?.startsWith(monthKey) ? picked : busy.find((d) => d >= today) ?? busy.at(-1) ?? `${monthKey}-01`
  const agenda = marks.filter((m) => m.day === selected)

  // whole weeks, Monday first, that cover the month
  const lead = (month.day() + 6) % 7
  const first = month.subtract(lead, 'day')
  const days = Array.from({ length: Math.ceil((lead + month.daysInMonth()) / 7) * 7 }, (_, n) => first.add(n, 'day'))

  const pick = (date: string) => {
    setMonth(dayjs(date).startOf('month'))
    setPicked(keyOf(date))
  }

  return (
    <>
      <section className="eh-chart eh-tall eh-wide eh-cal">
        <div className="eh-cal-month">
          <div className="eh-mini-head">
            <h2>Course Calendar</h2>
            <button type="button" onClick={() => setMonth(month.subtract(1, 'month'))} aria-label="Previous month"><ChevronLeft size={15} /></button>
            <strong aria-live="polite">{month.format('MMM YYYY')}</strong>
            <button type="button" onClick={() => setMonth(month.add(1, 'month'))} aria-label="Next month"><ChevronRight size={15} /></button>
            <button type="button" onClick={() => pick(today)}>Today</button>
          </div>
          <div className="eh-mini-grid">
            {WEEKDAYS.map((w) => <span key={w} className="eh-mini-weekday">{w}</span>)}
            {days.map((d) => {
              const key = keyOf(d)
              if (d.month() !== month.month()) return <span key={key} className="eh-day is-outside">{d.date()}</span>
              const kinds = [...new Set(marks.filter((m) => m.day === key).map((m) => m.kind))]
              return (
                <button
                  key={key} type="button" onClick={() => setPicked(key)} aria-pressed={key === selected}
                  aria-label={[d.format('D MMMM'), ...kinds.map((k) => KINDS[k].label)].join(', ')}
                  className={`eh-day${kinds.length ? ' has-marks' : ''}${key === today ? ' is-today' : ''}${key === selected ? ' is-picked' : ''}`}
                >
                  <time dateTime={key}>{d.date()}</time>
                  <span className="eh-dots" aria-hidden="true">{kinds.map((k) => <i key={k} className={`k-${k}`} />)}</span>
                </button>
              )
            })}
          </div>
          <div className="eh-mini-key">
            {(Object.keys(KINDS) as Kind[]).map((k) => <span key={k}><i className={`k-${k}`} aria-hidden="true" /> {KINDS[k].label}</span>)}
          </div>
        </div>

        <div className="eh-agenda">
          <h3>{dayjs(selected).format('dddd, D MMMM')}</h3>
          {agenda.length ? (
            <ul className="scrollbar-thin">
              {agenda.map((m) => {
                const Icon = KINDS[m.kind].icon
                return (
                  <li key={m.key}>
                    <Link to={learningTabPath(stateOf(m.item))} className={`eh-event k-${m.kind}-event`}>
                      <Icon size={16} aria-hidden="true" />
                      <span>
                        <strong>{m.item.courseName}</strong>
                        <span>{KINDS[m.kind].label}{m.item.batchName && ` · ${m.item.batchName}`}</span>
                      </span>
                    </Link>
                  </li>
                )
              })}
            </ul>
          ) : (
            <p>Nothing on this day.</p>
          )}
        </div>
      </section>

      <MyCourses items={listed} onPick={pick} />
    </>
  )
}

import { Link } from 'react-router-dom'
import { Tooltip } from 'antd'
import dayjs from 'dayjs'
import type { MyLearningItem } from '../../api/types'
import { learningTabPath } from '../self-service/learningTabs'
import { STATES, stateOf, type Range } from './employeeCourses'

const courses = (n: number) => `${n} ${n === 1 ? 'course' : 'courses'}`

const RADIUS = 54
const AROUND = 2 * Math.PI * RADIUS

/** Donut: how many courses are in each state, the total in the middle. */
export function StatusDonut({ items }: { items: MyLearningItem[] }) {
  const counts = STATES.map((s) => ({ ...s, count: items.filter((i) => stateOf(i) === s.key).length }))
  const shown = counts.filter((s) => s.count > 0)
  return (
    <section className="eh-chart">
      <h2>Course Status</h2>
      <div className="eh-donut">
        <svg viewBox="0 0 140 140" role="img" aria-label={counts.map((s) => `${s.label}: ${s.count}`).join(', ')}>
          <circle cx="70" cy="70" r={RADIUS} className="eh-donut-track" />
          {shown.map((s, n) => {
            const before = shown.slice(0, n).reduce((sum, x) => sum + x.count, 0)
            const length = (s.count / items.length) * AROUND
            const gap = shown.length > 1 ? 2.5 : 0
            return (
              <Tooltip key={s.key} title={`${s.label}: ${courses(s.count)}`}>
                <circle
                  cx="70" cy="70" r={RADIUS} className={`eh-donut-part is-${s.key}`}
                  strokeDasharray={`${Math.max(length - gap, 1)} ${AROUND}`}
                  strokeDashoffset={-(before / items.length) * AROUND}
                />
              </Tooltip>
            )
          })}
          <text x="70" y="70" className="eh-donut-total">{items.length}</text>
          <text x="70" y="88" className="eh-donut-unit">{items.length === 1 ? 'course' : 'courses'}</text>
        </svg>
        <ul className="eh-legend">
          {counts.map((s) => (
            <li key={s.key}>
              <Link to={learningTabPath(s.key)}>
                <i className={`is-${s.key}`} aria-hidden="true" /> {s.label} <strong>{s.count}</strong>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}

/** Columns: the courses in each category, stacked by state. */
export function CategoryColumns({ items }: { items: MyLearningItem[] }) {
  const categories = [...new Set(items.map((i) => i.category || 'Other'))]
    .map((name) => ({ name, list: items.filter((i) => (i.category || 'Other') === name) }))
    .sort((a, b) => b.list.length - a.list.length)
    .slice(0, 5)
  const most = Math.max(1, ...categories.map((c) => c.list.length))
  return (
    <section className="eh-chart">
      <h2>Courses by Category</h2>
      {categories.length === 0 && <p className="eh-none">No courses in this period.</p>}
      <ul className="eh-columns">
        {categories.map((c) => {
          const parts = STATES.map((s) => ({ ...s, count: c.list.filter((i) => stateOf(i) === s.key).length })).filter((s) => s.count > 0)
          return (
            <li key={c.name} aria-label={`${c.name}: ${parts.map((p) => `${p.count} ${p.label}`).join(', ')}`}>
              <strong>{c.list.length}</strong>
              <div className="eh-column">
                <div style={{ height: `${(c.list.length / most) * 100}%` }}>
                  {parts.map((p) => (
                    <Tooltip key={p.key} title={`${c.name} · ${p.label}: ${courses(p.count)}`}>
                      <span className={`is-${p.key}`} style={{ flexGrow: p.count }} />
                    </Tooltip>
                  ))}
                </div>
              </div>
              <span className="eh-column-name" title={c.name}>{c.name}</span>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

const SERIES = [{ key: 'assigned', label: 'Assigned' }, { key: 'completed', label: 'Completed' }] as const

/**
 * The time axis, oldest first: days up to a month, weeks up to four months, else months (the last 36 at most). Without
 * a range it fits how long the employee has had courses, so a new joiner does not get months of nothing.
 */
function periodsOf(items: MyLearningItem[], range: Range | null) {
  const today = dayjs().startOf('day')
  const dates = items.flatMap((i) => [i.assignedAt, i.completedAt]).filter((d): d is string => !!d).map((d) => dayjs(d).valueOf())
  const first = dates.length ? dayjs(Math.min(...dates)).startOf('day') : today
  const week = today.subtract(7, 'day')
  let from = range?.from ?? (first.subtract(1, 'day').isBefore(week) ? first.subtract(1, 'day') : week)
  const to = range?.to ?? today.endOf('day')
  const length = to.diff(from, 'day') + 1
  const unit: 'day' | 'week' | 'month' = length <= 31 ? 'day' : length <= 124 ? 'week' : 'month'
  const sixth = today.startOf('month').subtract(5, 'month')
  if (!range && unit === 'month' && sixth.isBefore(from)) from = sixth
  const starts = []
  let start = unit === 'week' ? from.subtract((from.day() + 6) % 7, 'day') : from.startOf(unit)
  while (!start.isAfter(to)) {
    starts.push(start)
    start = start.add(1, unit)
  }
  const steps = starts.slice(-36).map((s) => {
    const next = s.add(1, unit)
    const during = (date?: string | null) =>
      !!date && !dayjs(date).isBefore(s) && dayjs(date).isBefore(next) && !dayjs(date).isBefore(from) && !dayjs(date).isAfter(to)
    return {
      name: s.format(unit !== 'month' ? 'D MMM' : starts.length > 12 ? 'MMM YY' : 'MMM'),
      title: unit === 'month' ? s.format('MMMM YYYY') : `${unit === 'week' ? 'Week of ' : ''}${s.format('D MMMM YYYY')}`,
      assigned: items.filter((i) => during(i.assignedAt)).length,
      completed: items.filter((i) => during(i.completedAt)).length,
    }
  })
  return { unit, steps }
}

/** Paired columns: the courses assigned and completed in each day, week or month. */
export function LearningActivity({ items, range }: { items: MyLearningItem[]; range: Range | null }) {
  const { unit, steps } = periodsOf(items, range)
  const most = Math.max(1, ...steps.flatMap((m) => [m.assigned, m.completed]))
  const every = Math.ceil(steps.length / 10) // a long axis names only some of its steps
  return (
    <section className="eh-chart eh-wide">
      <div className="eh-chart-head">
        <h2>Learning Activity <small>by {unit}</small></h2>
        <ul className="eh-key">
          {SERIES.map((s) => <li key={s.key}><i className={`s-${s.key}`} aria-hidden="true" /> {s.label}</li>)}
        </ul>
      </div>
      <ul className="eh-months">
        {steps.map((m, n) => {
          const text = `${m.title}: ${m.assigned} assigned, ${m.completed} completed`
          return (
            <li key={m.title} aria-label={text}>
              <Tooltip title={text}>
                <div className="eh-pair">
                  {SERIES.map((s) => (
                    <span key={s.key}>
                      {m[s.key] > 0 && <b style={{ bottom: `${(m[s.key] / most) * 100}%` }}>{m[s.key]}</b>}
                      <span className={`s-${s.key}`} style={{ height: `${(m[s.key] / most) * 100}%` }} />
                    </span>
                  ))}
                </div>
              </Tooltip>
              <span className="eh-step-name">{(steps.length - 1 - n) % every === 0 ? m.name : '\u00a0'}</span>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

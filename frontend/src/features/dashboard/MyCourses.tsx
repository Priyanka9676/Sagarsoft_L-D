import { Link } from 'react-router-dom'
import dayjs from 'dayjs'
import { ArrowRight } from 'lucide-react'
import type { MyLearningItem } from '../../api/types'
import { useAuth } from '../../auth/AuthContext'
import { P } from '../../auth/privileges'
import { coursePath, feedbackPath, learningTabPath } from '../self-service/learningTabs'
import { Cover } from './Cover'
import { dueOf, endOf, stateOf, type State } from './employeeCourses'

const ROWS = 6
// what the employee can still act on comes first
const ORDER: State[] = ['in_progress', 'not_started', 'completed', 'expired']

const long = (date: string) => dayjs(date).format('D MMM YYYY')
const short = (date: string) => dayjs(date).format(dayjs(date).isSame(dayjs(), 'year') ? 'D MMM' : 'D MMM YY')

/** Where a course stands today, in a few words. */
function standing(i: MyLearningItem) {
  if (i.status === 'completed') return 'Completed'
  if (i.isExpired) return 'Expired'
  const due = dueOf(i)
  if (!due) return 'Open'
  const days = dayjs(due).startOf('day').diff(dayjs().startOf('day'), 'day')
  const left = days < 0 ? 'Overdue' : days === 0 ? 'Ends today' : `${days} ${days === 1 ? 'day' : 'days'} left`
  return i.progressPct > 0 ? `${Math.round(i.progressPct)}% · ${left}` : left
}

/** The one thing to do with this course now. */
function Action({ item }: { item: MyLearningItem }) {
  const { has } = useAuth()
  const name = item.courseName
  const open = item.status !== 'completed' && !item.isExpired
  if (open && has(P.learningLaunch)) {
    const started = item.status === 'in_progress'
    const verb = started ? 'Continue' : 'Start'
    return <Link to={coursePath(item.enrollmentId, started ? 'in_progress' : 'not_started')} className="eh-act" aria-label={`${verb} ${name}`}>{verb}</Link>
  }
  if (item.status === 'completed' && !item.feedbackSubmitted && has(P.feedbackSubmit)) {
    return <Link to={feedbackPath(item.enrollmentId)} className="eh-act is-quiet" aria-label={`Give feedback on ${name}`}>Feedback</Link>
  }
  if (item.canReview && has(P.learningLaunch)) {
    return <Link to={coursePath(item.enrollmentId, 'completed')} className="eh-act is-quiet" aria-label={`Review ${name}`}>Review</Link>
  }
  return <Link to={learningTabPath(stateOf(item))} className="eh-act is-quiet" aria-label={`View ${name}`}>View</Link>
}

/** The employee's courses as a table. Picking a course shows the day it was assigned in the calendar (`onPick`). */
export function MyCourses({ items, onPick }: { items: MyLearningItem[]; onPick: (date: string) => void }) {
  const rows = [...items]
    .sort((a, b) => ORDER.indexOf(stateOf(a)) - ORDER.indexOf(stateOf(b)) || (b.assignedAt ?? '').localeCompare(a.assignedAt ?? ''))
    .slice(0, ROWS)

  return (
    <section className="eh-chart eh-tall eh-wide">
      <div className="eh-chart-head">
        <h2>My Courses</h2>
        <Link to="/my-learning" className="eh-all">
          {items.length > rows.length ? `All ${items.length} courses` : 'My Learning'} <ArrowRight size={13} aria-hidden="true" />
        </Link>
      </div>
      {rows.length === 0 ? (
        <p className="eh-none">No courses in this period.</p>
      ) : (
        <table className="eh-table">
          <thead>
            <tr>
              <th scope="col">Course</th>
              <th scope="col">Assigned</th>
              <th scope="col">Last day</th>
              <th scope="col">Status</th>
              <th scope="col"><span className="visually-hidden">Action</span></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((i) => {
              const date = i.assignedAt ?? endOf(i)
              const due = dueOf(i)
              const told = [i.courseName, i.assignedAt ? `assigned ${long(i.assignedAt)}` : 'assigned date not available'].join(', ')
              return (
                <tr key={i.enrollmentId}>
                  <td>
                    <button type="button" className="eh-table-course" aria-label={told} title="Show in the calendar" onClick={() => date && onPick(date)}>
                      <span className="eh-thumb" aria-hidden="true"><Cover course={i} /></span>
                      <span>
                        <strong>{i.courseName}</strong>
                        <span>{i.batchName || i.category}</span>
                      </span>
                    </button>
                  </td>
                  <td>{i.assignedAt ? short(i.assignedAt) : '–'}</td>
                  <td>{due ? short(due) : '–'}</td>
                  <td><span className={`eh-state is-${stateOf(i)}`}>{standing(i)}</span></td>
                  <td><Action item={i} /></td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
    </section>
  )
}

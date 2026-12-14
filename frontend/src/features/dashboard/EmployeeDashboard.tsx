import { useState } from 'react'
import { Link } from 'react-router-dom'
import { DatePicker, Segmented } from 'antd'
import dayjs, { type Dayjs } from 'dayjs'
import { ArrowRight, BookOpen, ClipboardCheck, Clock3, FileCheck2, Target, TriangleAlert } from 'lucide-react'
import { myPendingPolicies } from '../../api/hrPolicies'
import { searchCourses } from '../../api/learning'
import { getMyLearning } from '../../api/self'
import type { CourseSearchItem } from '../../api/types'
import { useAuth } from '../../auth/AuthContext'
import { P } from '../../auth/privileges'
import { ErrorBlock, LoadingBlock } from '../../components/ui/State'
import { useQuery } from '../../hooks/useQuery'
import { feedbackPath, learningTabPath } from '../self-service/learningTabs'
import { CourseSpotlight, slidesOf } from './CourseSpotlight'
import { Cover } from './Cover'
import { EmployeeCalendar } from './EmployeeCalendar'
import { CategoryColumns, LearningActivity, StatusDonut } from './EmployeeCharts'
import { PERIODS, dueOf, inRange, rangeOf, type Period } from './employeeCourses'

const day = (date: string) => dayjs(date).format('D MMM YYYY')
const greeting = (hour: number) => (hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening')

/** A published course the employee is not enrolled in; opens it in the Course Catalog. */
function CatalogCard({ course }: { course: CourseSearchItem }) {
  const facts = [
    course.moduleCount ? `${course.moduleCount} ${course.moduleCount === 1 ? 'module' : 'modules'}` : null,
    course.durationHours ? `${course.durationHours} hrs` : null,
    course.level,
  ].filter(Boolean).join(' · ')
  return (
    <li className="eh-course">
      <div className="eh-course-cover"><Cover course={course} /></div>
      <div className="eh-course-body">
        <div className="eh-course-category">{course.category}</div>
        <h3 className="eh-course-name" title={course.name}>{course.name}</h3>
        <div className="eh-course-batch">{facts}</div>
        <Link to={`/course-catalog?q=${encodeURIComponent(course.name)}`} className="eh-course-button is-quiet is-bottom" aria-label={`View ${course.name} in the catalog`}>
          View Course
        </Link>
      </div>
    </li>
  )
}

/** One thing waiting on the employee: a policy to acknowledge or a course to give feedback on. */
interface Task { key: string; title: string; detail: string; to: string; action: string; label: string; policy: boolean }

/** Ready-made date ranges in the custom picker. */
function datePresets(): { label: string; value: [Dayjs, Dayjs] }[] {
  const today = dayjs()
  const lastMonth = today.subtract(1, 'month')
  const lastYear = today.subtract(1, 'year')
  return [
    { label: 'This month', value: [today.startOf('month'), today] },
    { label: 'Last month', value: [lastMonth.startOf('month'), lastMonth.endOf('month')] },
    { label: 'Last 3 months', value: [today.subtract(3, 'month'), today] },
    { label: 'This year', value: [today.startOf('year'), today] },
    { label: 'Last year', value: [lastYear.startOf('year'), lastYear.endOf('year')] },
  ]
}

/** The employee's home page: a welcome with a moving course card, the headline numbers, what needs attention, a grid of graphs, the course calendar and table, then what to explore. */
export function EmployeeDashboard() {
  const { user, has } = useAuth()
  const learns = has(P.learningView)
  const learning = useQuery((signal) => getMyLearning('assigned', signal), 'employee-home-learning', learns)
  const policies = useQuery((signal) => myPendingPolicies(signal), 'dashboard-pending-policies', has(P.policyAck))
  const browses = has(P.catalogView)
  const catalog = useQuery((signal) => searchCourses({ sort: 'popularity', page: 1, pageSize: 15 }, signal), 'employee-home-catalog', browses)
  const latest = useQuery((signal) => searchCourses({ sort: 'published', order: 'desc', page: 1, pageSize: 15 }, signal), 'employee-home-newest', browses)
  const [period, setPeriod] = useState<Period>('all')
  const [custom, setCustom] = useState<[Dayjs, Dayjs]>(() => [dayjs().subtract(1, 'month'), dayjs()])

  if (learning.loading && !learning.data) return <LoadingBlock />
  if (learning.error) return <ErrorBlock error={learning.error} onRetry={learning.refetch} />

  const items = learning.data?.items ?? []
  const stats = learning.data?.stats
  // the course that ends first leads; courses without a date go last
  const todo = items.filter((i) => i.status !== 'completed' && !i.isExpired).sort((a, b) => (dueOf(a) ?? '9999').localeCompare(dueOf(b) ?? '9999'))
  const completed = items.filter((i) => i.status === 'completed')
  const expired = items.filter((i) => i.status !== 'completed' && i.isExpired)
  const [next] = todo
  // the numbers and graphs look back over the picked period; the banner and what needs attention are about now
  const range = rangeOf(period, custom)
  const shown = items.filter((i) => inRange(i, range))
  const shownTodo = todo.filter((i) => shown.includes(i))
  const shownDone = shown.filter((i) => i.status === 'completed').length
  const shownExpired = expired.filter((i) => shown.includes(i))
  const lastEnded = shownExpired.map(dueOf).filter((d): d is string => !!d).sort().at(-1)
  const enrolled = new Set(items.map((i) => i.courseId))
  const notMine = (list: CourseSearchItem[] = []) => list.filter((c) => !enrolled.has(c.id))
  const explore = notMine(catalog.data?.items).slice(0, 4)
  const slides = slidesOf({ todo, newest: notMine(latest.data?.items), popular: notMine(catalog.data?.items), canLaunch: has(P.learningLaunch) })
  const done = shown.length ? Math.round((shownDone / shown.length) * 100) : 0
  const firstName = user?.name.split(/\s+/)[0] ?? ''

  const tasks: Task[] = [
    ...(policies.data ?? []).map((p) => ({
      key: `p${p.versionId}`, title: p.policyName, detail: `Mandatory policy · v${p.versionNumber}`,
      to: `/hr-policies/view/${p.versionId}`, action: 'Review', label: `Review & Acknowledge ${p.policyName}`, policy: true,
    })),
    ...(has(P.feedbackSubmit) ? completed.filter((i) => !i.feedbackSubmitted) : []).map((i) => ({
      key: `f${i.enrollmentId}`, title: i.courseName, detail: 'Training feedback',
      to: feedbackPath(i.enrollmentId), action: 'Give feedback', label: `Submit Feedback for ${i.courseName}`, policy: false,
    })),
  ]
  const waiting = [todo.length ? `${todo.length} ${todo.length === 1 ? 'course' : 'courses'} to finish` : 'no courses waiting']
  if (tasks.length) waiting.push(`${tasks.length} ${tasks.length === 1 ? 'item that needs' : 'items that need'} your attention`)

  return (
    <div className="eh">
      <section className="eh-welcome">
        <div className="eh-welcome-text">
          <p>{dayjs().format('dddd, D MMMM YYYY')}</p>
          <h2>{greeting(dayjs().hour())}, {firstName}! Welcome back.</h2>
          <p>You have {waiting.join(' and ')}.</p>
        </div>
        {slides.length ? <CourseSpotlight slides={slides} /> : browses && <Link to="/course-catalog" className="eh-next-start">Browse Courses</Link>}
      </section>

      {items.length > 0 && (
        <div className="eh-period">
          <h2>My Overview <small>{range ? `${day(range.from.toISOString())} – ${day(range.to.toISOString())}` : 'All time'}</small></h2>
          <div className="eh-period-pick">
            {period === 'custom' && (
              <DatePicker.RangePicker
                value={custom} presets={datePresets()} format="D MMM YYYY" allowClear={false}
                onChange={(v) => v?.[0] && v[1] && setCustom([v[0], v[1]])}
              />
            )}
            <Segmented<Period> aria-label="Time period" options={PERIODS.map((p) => ({ label: p.label, value: p.value }))} value={period} onChange={setPeriod} />
          </div>
        </div>
      )}

      {stats && (
        <ul className="eh-numbers">
          {[
            { label: 'Completion Rate', value: `${done}%`, note: `${shownDone} of ${shown.length} courses`, icon: <Target size={22} />, tone: 'green', to: learningTabPath('completed') },
            { label: 'Courses To Do', value: shownTodo.length, note: next && dueOf(next) ? `${dayjs(dueOf(next)).isBefore(dayjs(), 'day') ? 'Overdue since' : 'Next ends'} ${day(dueOf(next)!)}` : 'Nothing due', icon: <BookOpen size={22} />, tone: 'blue', to: '/my-learning' },
            { label: 'Learning Hours', value: stats.hoursCompleted, note: 'All time, completed courses', icon: <Clock3 size={22} />, tone: 'amber', to: learningTabPath('completed') },
            { label: 'Expired', value: shownExpired.length, note: lastEnded ? `Last one ended ${day(lastEnded)}` : 'None missed', icon: <TriangleAlert size={22} />, tone: 'red', to: learningTabPath('expired') },
          ].map((n) => (
            <li key={n.label}>
              <Link to={n.to} className="eh-number">
                <span className={`eh-icon is-${n.tone}`} aria-hidden="true">{n.icon}</span>
                <span className="eh-tile-text">
                  <span>{n.label}</span>
                  <b>{n.value}</b>
                  <span>{n.note}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {tasks.length > 0 && (
        <section className="eh-attention">
          <h2>Needs Your Attention</h2>
          <ul>
            {tasks.map((t) => (
              <li key={t.key}>
                <span className={`eh-icon ${t.policy ? 'is-green' : 'is-amber'}`} aria-hidden="true">
                  {t.policy ? <FileCheck2 size={18} /> : <ClipboardCheck size={18} />}
                </span>
                <span className="eh-tile-text"><strong>{t.title}</strong><span>{t.detail}</span></span>
                <Link to={t.to} className="eh-tile-button" aria-label={t.label}>{t.action}</Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {items.length > 0 && (
        <div className="eh-board">
          <StatusDonut items={shown} />
          <LearningActivity items={items} range={range} />
          <CategoryColumns items={shown} />
          <EmployeeCalendar items={items} listed={shown} />
        </div>
      )}

      {explore.length > 0 && (
        <section>
          <div className="eh-head">
            <h2>Explore More Courses</h2>
            <Link to="/course-catalog">Browse catalog <ArrowRight size={14} aria-hidden="true" /></Link>
          </div>
          <ul className="eh-courses">
            {explore.map((c) => <CatalogCard key={c.id} course={c} />)}
          </ul>
        </section>
      )}
    </div>
  )
}

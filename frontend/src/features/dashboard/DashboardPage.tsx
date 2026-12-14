import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { BarChart3, BookOpen, ChevronRight, ClipboardCheck, FileCheck2, GraduationCap, FileText, LibraryBig } from 'lucide-react'
import { getMyLearning } from '../../api/self'
import type { MyLearningItem } from '../../api/types'
import { useAuth } from '../../auth/AuthContext'
import { P } from '../../auth/privileges'
import { EmptyBlock } from '../../components/ui/State'
import { useQuery } from '../../hooks/useQuery'
import { PendingPolicies } from '../hr-policies/PendingPolicies'
import { ContentLook } from '../learning-management/content/ContentLook'
import { courseCoverUrl } from '../learning-management/content/courseCover'
import { coursePath, feedbackPath } from '../self-service/learningTabs'
import { EmployeeDashboard } from './EmployeeDashboard'

interface QuickAccess { to: string; title: string; sub: string; icon: ReactNode; tone: string; allowed: boolean }

/** The course's cover, or its category's default artwork. */
function CourseThumb({ item }: { item: MyLearningItem }) {
  const [failed, setFailed] = useState<string | null>(null)
  const src = courseCoverUrl({ coverImageUrl: item.coverImageUrl, category: item.category ?? '' }, failed)
  return <img src={src} alt="" className="course-row-cover" onError={() => setFailed(src)} />
}

/** Employees get their own home page; every other role gets the welcome page below. */
export default function DashboardPage() {
  const { user } = useAuth()
  return user?.role === 'employee' ? <EmployeeDashboard /> : <WelcomePage />
}

/**
 * The source LMS's dashboard: a welcome page (the title is in the topbar) with "Quick access" cards to the areas the
 * user may open, and the training feedback still waiting for them. Cards follow the user's privileges.
 */
function WelcomePage() {
  const { has } = useAuth()

  const firstReport = [
    { to: '/reports/completion', p: P.reportCompletion },
    { to: '/reports/group-training', p: P.reportGroup },
    { to: '/reports/category-participation', p: P.reportCategory },
    { to: '/reports/feedback', p: P.reportFeedback },
    { to: '/reports/employee-history', p: P.reportEmployeeHistory },
  ].find((r) => has(r.p))

  const cards: QuickAccess[] = [
    { to: '/my-learning', title: 'My Learning', sub: 'Courses, Quizzes & Certificates', icon: <BookOpen size={20} />, tone: 'purple', allowed: has(P.learningView) },
    { to: '/hr-policies', title: 'General Documents', sub: 'Published Policies & Acknowledgements', icon: <FileCheck2 size={20} />, tone: 'green', allowed: has(P.policyAck) },
    { to: '/course-admin', title: 'Course Schedule', sub: 'Batches, Enrollments & Approvals', icon: <LibraryBig size={20} />, tone: 'green', allowed: has(P.batchManage) },
    { to: '/course-content', title: 'Course Content', sub: 'Courses, Modules & Quiz Questions', icon: <FileText size={20} />, tone: 'amber', allowed: has(P.contentView) },
    { to: firstReport?.to ?? '/reports/completion', title: 'Reports', sub: 'Completion, Training & Feedback', icon: <BarChart3 size={20} />, tone: 'pink', allowed: Boolean(firstReport) },
  ].filter((c) => c.allowed)

  // Completed courses whose Training Feedback has not been submitted yet (disappears as soon as it is).
  const canGiveFeedback = has(P.learningView) && has(P.feedbackSubmit)
  const completed = useQuery((signal) => getMyLearning('completed', signal), 'dashboard-pending-feedback', canGiveFeedback)
  const pending = (completed.data?.items ?? []).filter((i) => !i.feedbackSubmitted)

  // Enrolled courses the learner has not started yet (open, not expired) are pending too.
  const notStartedList = useQuery((signal) => getMyLearning('not_started', signal), 'dashboard-pending-courses', has(P.learningView))
  const notStarted = (notStartedList.data?.items ?? []).filter((i) => i.status === 'enrolled' && !i.isExpired)

  return (
    <ContentLook>
    <div className="lms-dashboard">
      <div className="section-title-mini">Quick Access</div>
      {cards.length === 0 ? (
        <div className="rp-card mb-3"><EmptyBlock text="Nothing is available for your role yet." /></div>
      ) : (
        <div className="row g-3 mb-3">
          {cards.map((c) => (
            <div className="col-xl-4 col-md-6" key={c.to + c.title}>
              <Link to={c.to} className="qa-link">
                <div className={`rp-card qa-card is-${c.tone}`}>
                  <div className="qa-icon" aria-hidden="true">{c.icon}</div>
                  <div className="qa-text">
                    <div className="qa-title">{c.title}</div>
                    <div className="qa-sub">{c.sub}</div>
                  </div>
                  <ChevronRight size={18} className="qa-arrow" aria-hidden="true" />
                </div>
              </Link>
            </div>
          ))}
        </div>
      )}

      <PendingPolicies />

      {notStarted.length > 0 && (
        <div className={`rp-card${pending.length > 0 ? ' mb-3' : ''}`}>
          <div className="pending-head">
            <h6><span className="pending-icon"><GraduationCap size={16} /></span> Pending Courses</h6>
          </div>
          <ul className="list-unstyled mb-0">
            {notStarted.map((i) => (
              <li className="pending-row" key={i.enrollmentId}>
                <CourseThumb item={i} />
                <div className="flex-grow-1 min-w-0">
                  <div className="pending-name">{i.courseName}</div>
                  <div className="pending-sub">
                    {[i.batchName, i.dueDate ? `Due ${i.dueDate}` : i.endDate ? `Ends ${i.endDate}` : null].filter(Boolean).join(' · ') || '-'}
                  </div>
                </div>
                <div className="d-flex align-items-center gap-3">
                  <span className="badge-mandatory">Not Started</span>
                  {has(P.learningLaunch) && <Link to={coursePath(i.enrollmentId, 'not_started')} className="btn btn-sm btn-brand">Start Course</Link>}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {pending.length > 0 && (
        <div className="rp-card">
          <div className="pending-head">
            <h6><span className="pending-icon"><ClipboardCheck size={16} /></span> Pending Training Feedback</h6>
          </div>
          <ul className="list-unstyled mb-0">
            {pending.map((i) => (
              <li className="pending-row" key={i.enrollmentId}>
                <CourseThumb item={i} />
                <div className="flex-grow-1 min-w-0">
                  <div className="pending-name">{i.courseName}</div>
                  <div className="pending-sub">{i.batchName || '-'}</div>
                </div>
                <Link to={feedbackPath(i.enrollmentId)} className="btn btn-sm btn-brand">Submit Feedback</Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
    </ContentLook>
  )
}

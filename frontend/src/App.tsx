import { lazy, type ReactNode } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { RequireAuth, RequirePrivilege, useAuth } from './auth/AuthContext'
import { P } from './auth/privileges'
import { CALENDAR_ENABLED } from './features/flags'
import { AppLayout } from './layouts/AppLayout'
import { firstAllowedPath } from './layouts/navConfig'

// Every page is lazy: its code and its data are fetched only when the route is visited.
const LoginPage = lazy(() => import('./features/auth/LoginPage'))
const DashboardPage = lazy(() => import('./features/dashboard/DashboardPage'))
const AdminPanelPage = lazy(() => import('./features/administration/AdminPanelPage'))
const RolesPrivilegesPage = lazy(() => import('./features/administration/RolesPrivilegesPage'))
const NotificationSettingsPage = lazy(() => import('./features/notifications/settings/NotificationSettingsPage'))
const NotificationLogPage = lazy(() => import('./features/notifications/log/NotificationLogPage'))
const AuditLogPage = lazy(() => import('./features/administration/AuditLogPage'))
const CourseCategoriesPage = lazy(() => import('./features/administration/course-categories'))
const CompletionReportPage = lazy(() => import('./features/reports/CompletionReportPage'))
const GroupTrainingPage = lazy(() => import('./features/reports/GroupTrainingPage'))
const CategoryParticipationPage = lazy(() => import('./features/reports/CategoryParticipationPage'))
const FeedbackReportPage = lazy(() => import('./features/reports/FeedbackReportPage'))
const TrainingParticipationPage = lazy(() => import('./features/reports/TrainingParticipationPage'))
const EmployeeHistoryPage = lazy(() => import('./features/reports/employee-history'))
const EmployeeRecordPage = lazy(() => import('./features/reports/employee-history').then((m) => ({ default: m.EmployeeRecordPage })))
const MyTrainingHistoryPage = lazy(() => import('./features/reports/employee-history').then((m) => ({ default: m.MyTrainingHistoryPage })))
const LmsAdminPage = lazy(() => import('./features/learning-management/LmsAdminPage'))
const LmsContentPage = lazy(() => import('./features/learning-management/LmsContentPage'))
const AnnouncementsPage = lazy(() => import('./features/learning-management/AnnouncementsPage'))
const ApprovalsPage = lazy(() => import('./features/approvals'))
const EnrollmentRequestsPage = lazy(() => import('./features/enrollment-requests'))
const MyNotificationsPage = lazy(() => import('./features/notifications/inbox/MyNotificationsPage'))
const CalendarPage = lazy(() => import('./features/calendar/CalendarPage'))
const MyLearningPage = lazy(() => import('./features/self-service/MyLearningPage'))
const CourseCatalogPage = lazy(() => import('./features/self-service/CourseCatalogPage'))
const CoursePlayerPage = lazy(() => import('./features/self-service/CoursePlayerPage'))
const FeedbackPage = lazy(() => import('./features/self-service/FeedbackPage'))
const MyPoliciesPage = lazy(() => import('./features/hr-policies/MyPoliciesPage'))
const PolicyViewerPage = lazy(() => import('./features/hr-policies/PolicyViewerPage'))
const PolicyAdminPage = lazy(() => import('./features/hr-policies/PolicyAdminPage'))
const PolicyEditPage = lazy(() => import('./features/hr-policies/PolicyEditPage'))
const PolicyDashboardPage = lazy(() => import('./features/hr-policies/PolicyDashboardPage'))
const PolicyReportPage = lazy(() => import('./features/hr-policies/PolicyReportPage'))
const ForbiddenPage = lazy(() => import('./features/errors/ForbiddenPage'))
const NotFoundPage = lazy(() => import('./features/errors/NotFoundPage'))

const guard = (privilege: string, el: ReactNode) => <RequirePrivilege privilege={privilege}>{el}</RequirePrivilege>

/** The policy admin screens: whoever manages policies, and whoever approves them. */
const policyAdmin = (el: ReactNode) => <RequirePrivilege anyOf={[P.policyAdmin, P.policyApprove]}>{el}</RequirePrivilege>

/** A page that moved: old links and bookmarks (/lms-admin?tab=approvals) open it at its new address, query and all. */
function Moved({ to }: { to: string }) {
  const { search, hash } = useLocation()
  return <Navigate to={{ pathname: to, search, hash }} replace />
}

function HomeRoute() {
  const { has } = useAuth()
  if (has(P.dashboard)) return <DashboardPage />
  const first = firstAllowedPath(has)
  return first && first !== '/' ? <Navigate to={first} replace /> : <Navigate to="/403" replace />
}

export function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route element={<RequireAuth><AppLayout /></RequireAuth>}>
        <Route path="/" element={<HomeRoute />} />

        <Route path="/admin" element={guard(P.userManage, <AdminPanelPage />)} />
        <Route path="/admin/roles-privileges" element={guard(P.roleManage, <RolesPrivilegesPage />)} />
        <Route path="/admin/notification-settings" element={guard(P.templateManage, <NotificationSettingsPage />)} />
        <Route path="/admin/notification-templates" element={<Moved to="/admin/notification-settings" />} />
        <Route path="/admin/notification-log" element={guard(P.logView, <NotificationLogPage />)} />
        <Route path="/admin/course-categories" element={guard(P.categoryManage, <CourseCategoriesPage />)} />
        <Route path="/admin/audit-log" element={guard(P.auditLogView, <AuditLogPage />)} />

        <Route path="/reports/completion" element={guard(P.reportCompletion, <CompletionReportPage />)} />
        <Route path="/reports/group-training" element={guard(P.reportGroup, <GroupTrainingPage />)} />
        <Route path="/reports/category-participation" element={guard(P.reportCategory, <CategoryParticipationPage />)} />
        <Route path="/reports/feedback" element={guard(P.reportFeedback, <FeedbackReportPage />)} />
        <Route path="/reports/employee-history" element={guard(P.reportEmployeeHistory, <EmployeeHistoryPage />)} />
        <Route path="/reports/employee-history/:userId" element={guard(P.reportEmployeeHistory, <EmployeeRecordPage />)} />
        <Route
          path="/reports/training-participation"
          element={<RequirePrivilege anyOf={[P.reportGroup, P.reportCategory]}><TrainingParticipationPage /></RequirePrivilege>}
        />

        <Route path="/course-admin" element={guard(P.batchManage, <LmsAdminPage />)} />
        <Route path="/course-content" element={guard(P.contentView, <LmsContentPage />)} />
        <Route path="/course-announcements" element={guard(P.announcementManage, <AnnouncementsPage />)} />
        {/* approvers decide new courses; authors see where their own stand */}
        <Route path="/approvals" element={<RequirePrivilege anyOf={[P.courseApprove, P.contentView]}><ApprovalsPage /></RequirePrivilege>} />
        <Route path="/course-requests" element={<RequirePrivilege anyOf={[P.requestApprove, P.batchManage]}><EnrollmentRequestsPage /></RequirePrivilege>} />
        {/* their old addresses (LMS Admin, LMS Content) */}
        <Route path="/lms-admin" element={<Moved to="/course-admin" />} />
        <Route path="/lms-content" element={<Moved to="/course-content" />} />

        <Route path="/my-learning" element={guard(P.learningView, <MyLearningPage />)} />
        {/* each employee's own training history; the organisation's is the report /reports/employee-history */}
        <Route path="/my-training-history" element={guard(P.trainingHistoryView, <MyTrainingHistoryPage />)} />
        {/* learners and course content managers search the published courses */}
        <Route path="/course-catalog" element={<RequirePrivilege anyOf={[P.catalogView]}><CourseCatalogPage /></RequirePrivilege>} />
        <Route path="/my-learning/:enrollmentId" element={guard(P.learningLaunch, <CoursePlayerPage />)} />
        <Route path="/my-learning/:enrollmentId/learn" element={guard(P.learningLaunch, <CoursePlayerPage fullScreen />)} />
        <Route path="/my-learning/:enrollmentId/feedback" element={guard(P.feedbackSubmit, <FeedbackPage />)} />

        <Route path="/hr-policies" element={guard(P.policyAck, <MyPoliciesPage />)} />
        <Route path="/hr-policies/view/:versionId" element={guard(P.policyAck, <PolicyViewerPage />)} />
        <Route path="/hr-policy-admin" element={policyAdmin(<PolicyAdminPage />)} />
        <Route path="/hr-policy-admin/:policyId" element={policyAdmin(<PolicyEditPage />)} />
        <Route path="/reports/hr-policy" element={guard(P.policyDashboard, <PolicyDashboardPage />)} />
        <Route path="/reports/hr-policy/:report" element={guard(P.policyDashboard, <PolicyReportPage />)} />

        {/* every signed-in user has notifications: no privilege */}
        <Route path="/notifications" element={<MyNotificationsPage />} />
        {/* every signed-in user has a calendar (their own courses); calendar.manage also sees and changes every event */}
        <Route
          path="/calendar"
          element={CALENDAR_ENABLED ? <RequirePrivilege anyOf={[P.calendarView, P.calendarManage]}><CalendarPage /></RequirePrivilege> : <Navigate to="/" replace />}
        />

        <Route path="/403" element={<ForbiddenPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  )
}

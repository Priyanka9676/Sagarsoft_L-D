import type { Privilege } from '../../api/types'
import { P } from '../../auth/privileges'
import { CALENDAR_ENABLED } from '../flags'

/** One line of the Roles & Privileges page. Ticking it grants every code in it; the server still checks each code.
 *  `action` marks something a role may do on a screen, listed under that screen. */
export interface PrivilegeRow { key: string; name: string; hint: string; codes: string[]; action?: boolean }
export interface PrivilegeSection { name: string; rows: PrivilegeRow[] }

const screen = (name: string, hint: string, ...codes: string[]): PrivilegeRow => ({ key: codes[0], name, hint, codes })
const action = (name: string, hint: string, code: string): PrivilegeRow => ({ key: code, name, hint, codes: [code], action: true })

/** The sidebar, section by section: a screen's row carries the name it has in the menu (layouts/navConfig.ts). */
const SECTIONS: PrivilegeSection[] = [
  { name: 'Self-Service', rows: [
    screen('Dashboard', 'Home page', P.dashboard),
    screen('My Learning', 'Own courses, quizzes, certificates and feedback',
      P.learningView, P.learningLaunch, 'progress.write_own', P.certificateViewOwn, P.feedbackSubmit),
    screen('My Training History', 'Own training record', P.trainingHistoryView),
    ...(CALENDAR_ENABLED ? [
      screen('Calendar', 'Own sessions and deadlines', P.calendarView),
      action('Schedule events', 'Add, move and cancel events; also opens the Calendar', P.calendarManage),
    ] : []),
    screen('Course Catalog', 'Search published courses', P.catalogView),
    screen('Request to Enroll', 'Ask for a course from the catalog', P.requestEnroll),
    screen('General Documents', 'Read and acknowledge policies', P.policyAck),
  ] },
  { name: 'Learning Management', rows: [
    screen('Course Schedule', 'Batches and enrolments', P.batchManage, P.enrollmentManage),
    action('Approve batches', 'Approve or reject on Course Schedule', P.batchApprove),
    screen('Course Content', 'Create and edit courses and quizzes', P.contentView),
    screen('Approvals', 'Approve new courses; without it a course waits for approval', P.courseApprove),
    screen('Announcements', 'Post to everyone, a role, a course or chosen people', P.announcementManage),
    screen('Course Requests', "Approve the course requests of direct reports", P.requestApprove),
  ] },
  { name: 'Policies', rows: [
    screen('Policy Creation', 'Create, publish and archive policies', P.policyAdmin),
    action('Approve policies', 'Approve or reject versions; also opens Policy Creation', P.policyApprove),
  ] },
  { name: 'Reports', rows: [
    screen('Learning Progress Report', 'Progress, completion and certificates', P.reportCompletion),
    screen('Location-Wise Training', 'Participation by location', P.reportGroup),
    screen('Category-Wise Participation', 'Participation by course category', P.reportCategory),
    screen('Training Feedback', 'Learner ratings and comments', P.reportFeedback),
    screen('Employee Training History', "Every employee's learning record", P.reportEmployeeHistory),
    screen('Policy Dashboard', 'Policy acknowledgement status', P.policyDashboard),
    action('Organisation-wide reports', 'Without it, reports show only direct reports', P.organizationReports),
    action('Export reports', 'Download as CSV or Excel', P.reportExport),
    action('Send reminders', 'Remind employees of pending training', P.reminderSend),
  ] },
  { name: 'Administration', rows: [
    screen('Admin Panel', 'Manage users', P.userManage),
    action('Branding & settings', 'Branding, certificate templates and batch approval settings', P.settingsManage),
    screen('Roles & Privileges', 'Choose what each role can do', P.roleManage),
    screen('Notification Settings', 'Templates, recipients and reminder days', P.templateManage),
    screen('Notification Log', 'Delivery history and resend', P.logView),
    screen('Course Lookups', 'Course categories, grades and bands', P.categoryManage),
    screen('Audit Log', 'What was done, by whom and when', P.auditLogView),
  ] },
]

/** Privileges no screen or route checks. A database that still holds them must not show them. */
const RETIRED = new Set(['ticket.create', 'ticket.view_own', 'ticket.queue.view', 'ticket.manage', 'certificate_template.view'])

/** Privileges of screens that wait for a later phase (features/flags.ts): not shown, and roles keep what they hold. */
const LATER = new Set<string>(CALENDAR_ENABLED ? [] : [P.calendarView, P.calendarManage])

/** The sections for this catalog: only codes the server knows, and any code not listed above gets a row under "Other". */
export function privilegeSections(catalog: Privilege[]): PrivilegeSection[] {
  const known = new Set(catalog.map((p) => p.code))
  const listed = new Set(SECTIONS.flatMap((s) => s.rows.flatMap((r) => r.codes)))
  const others = catalog
    .filter((p) => !listed.has(p.code) && !RETIRED.has(p.code) && !LATER.has(p.code))
    .map((p) => screen(p.name, p.description ?? '', p.code))
  return [...SECTIONS, { name: 'Other', rows: others }]
    .map((s) => ({ ...s, rows: s.rows.map((r) => ({ ...r, codes: r.codes.filter((c) => known.has(c)) })).filter((r) => r.codes.length > 0) }))
    .filter((s) => s.rows.length > 0)
}

import { buildPath, downloadFile, get, post, type Query } from './client'
import type {
  CategoryReport, CompletionFilterOptions, CompletionPage, EmployeeHistoryFilters, EmployeeHistoryPage, EmployeeRecord, FeedbackReport,
  GroupTrainingReport, ParticipationDim, ParticipationPage, ScoreReport,
} from './types'

/** API paths used by this module (relative to VITE_API_BASE_URL). {param} placeholders are filled by buildPath. */
export const reportPaths = {
  REPORT_COMPLETION: '/lms/reports/completion',
  REPORT_COMPLETION_FILTERS: '/lms/reports/completion/filters',
  REPORT_COMPLETION_EXPORT: '/lms/reports/completion/export',
  REPORT_SCORE_REPORT: '/lms/reports/completion/enrollments/{id}/score-report',
  REPORT_GROUP_TRAINING: '/lms/reports/group-training',
  REPORT_GROUP_TRAINING_EXPORT: '/lms/reports/group-training/export',
  REPORT_CATEGORY: '/lms/reports/category-participation',
  REPORT_CATEGORY_EXPORT: '/lms/reports/category-participation/export',
  REPORT_PARTICIPATION: '/lms/reports/training-participation',
  REPORT_FEEDBACK: '/lms/reports/feedback',
  REPORT_FEEDBACK_EXPORT: '/lms/reports/feedback/export',
  REPORT_REMINDERS: '/lms/reports/reminders',
  REPORT_EMPLOYEE_HISTORY: '/lms/reports/employee-history',
  REPORT_EMPLOYEE_HISTORY_FILTERS: '/lms/reports/employee-history/filters',
  REPORT_EMPLOYEE_HISTORY_EXPORT: '/lms/reports/employee-history/export',
  REPORT_EMPLOYEE_RECORD: '/lms/reports/employee-history/{id}',
  REPORT_EMPLOYEE_RECORD_EXPORT: '/lms/reports/employee-history/{id}/export',
  MY_TRAINING_HISTORY: '/lms/my/training-history',
  MY_TRAINING_HISTORY_EXPORT: '/lms/my/training-history/export',
} as const

export type ReportKey = 'completion' | 'groupTraining' | 'category' | 'feedback'

export const completionReport = (query: Query, signal?: AbortSignal) => get<CompletionPage>(reportPaths.REPORT_COMPLETION, { query, signal })
export const completionFilterOptions = (signal?: AbortSignal) => get<CompletionFilterOptions>(reportPaths.REPORT_COMPLETION_FILTERS, { signal })
export const scoreReport = (enrollmentId: number, signal?: AbortSignal) =>
  get<ScoreReport>(buildPath(reportPaths.REPORT_SCORE_REPORT, { id: enrollmentId }), { signal })
export const groupTrainingReport = (query: Query, signal?: AbortSignal) => get<GroupTrainingReport>(reportPaths.REPORT_GROUP_TRAINING, { query, signal })
export const categoryReport = (query: Query, signal?: AbortSignal) => get<CategoryReport>(reportPaths.REPORT_CATEGORY, { query, signal })
export const participationReport = (query: Query, signal?: AbortSignal) => get<ParticipationPage>(reportPaths.REPORT_PARTICIPATION, { query, signal })
export const feedbackReport = (query: Query, signal?: AbortSignal) => get<FeedbackReport>(reportPaths.REPORT_FEEDBACK, { query, signal })

const exportPath: Record<ReportKey, string> = {
  completion: reportPaths.REPORT_COMPLETION_EXPORT,
  groupTraining: reportPaths.REPORT_GROUP_TRAINING_EXPORT,
  category: reportPaths.REPORT_CATEGORY_EXPORT,
  feedback: reportPaths.REPORT_FEEDBACK_EXPORT,
}

/** Exports reuse the exact filters of the screen (page/pageSize are dropped). */
export function exportReport(report: ReportKey, format: 'csv' | 'xlsx', filters: Query) {
  const { page: _p, pageSize: _s, ...rest } = filters
  return downloadFile(exportPath[report], { ...rest, format }, `${report}.${format}`)
}

// ------------------------------------------------------------------------------------ Employee Training History
export const employeeHistory = (query: Query, signal?: AbortSignal) =>
  get<EmployeeHistoryPage>(reportPaths.REPORT_EMPLOYEE_HISTORY, { query, signal })
export const employeeHistoryFilters = (signal?: AbortSignal) =>
  get<EmployeeHistoryFilters>(reportPaths.REPORT_EMPLOYEE_HISTORY_FILTERS, { signal })
export const employeeRecord = (userId: number, query: Query, signal?: AbortSignal) =>
  get<EmployeeRecord>(buildPath(reportPaths.REPORT_EMPLOYEE_RECORD, { id: userId }), { query, signal })

/** The employee list as a file, with the screen's filters (page/pageSize are dropped). */
export function exportEmployeeHistory(format: 'csv' | 'xlsx', filters: Query) {
  const { page: _p, pageSize: _s, ...rest } = filters
  return downloadFile(reportPaths.REPORT_EMPLOYEE_HISTORY_EXPORT, { ...rest, format }, `employee-history.${format}`)
}

/** One employee's record as a file (the period of the screen applies). */
export const exportEmployeeRecord = (userId: number, format: 'csv' | 'xlsx', filters: Query) =>
  downloadFile(buildPath(reportPaths.REPORT_EMPLOYEE_RECORD_EXPORT, { id: userId }), { ...filters, format }, `employee-record.${format}`)

/** My Training History: the signed-in employee's own record (the API never takes an id for it), and its file. */
export const myTrainingHistory = (query: Query, signal?: AbortSignal) =>
  get<EmployeeRecord>(reportPaths.MY_TRAINING_HISTORY, { query, signal })
export const exportMyTrainingHistory = (format: 'csv' | 'xlsx', filters: Query) =>
  downloadFile(reportPaths.MY_TRAINING_HISTORY_EXPORT, { ...filters, format }, `my-training-history.${format}`)

/** `dim`/`key`/dates scope the reminder to a group / category cell; without them it is the course / batch scope. */
export interface ReminderBody {
  courseId?: number
  batchId?: string
  dim?: ParticipationDim
  key?: string
  dateFrom?: string
  dateTo?: string
}
export const sendReminders = (body: ReminderBody) => post<{ queued: number }>(reportPaths.REPORT_REMINDERS, { body })

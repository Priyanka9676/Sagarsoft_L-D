import type { EmployeeHistoryFilters, EmployeeState, EmployeeTraining } from '../../../api/types'

/** The list's filters, as they sit in the URL (empty = not filtered). */
export type HistoryFilterValues = {
  q: string
  location: string
  department: string
  state: string
  dateFrom: string
  dateTo: string
}

export const EMPTY_FILTERS: HistoryFilterValues = { q: '', location: '', department: '', state: 'all', dateFrom: '', dateTo: '' }

export const NO_OPTIONS: EmployeeHistoryFilters = { locations: [], departments: [] }

/** Former employees keep their history, so they can be listed on their own. */
export const STATE_OPTIONS: { value: EmployeeState; label: string }[] = [
  { value: 'all', label: 'All Employees' },
  { value: 'active', label: 'Active Employees' },
  { value: 'inactive', label: 'Former Employees' },
]

/** The period an employee's record is read over. */
export type Period = { dateFrom: string; dateTo: string }

/** What a training row opened: its certificate or its score report. */
export type TrainingPreview = { kind: 'certificate' | 'score'; training: EmployeeTraining } | null

/** The record's tabs: its trainings, the certificates they earned, the policies that apply (only with Policy Documents). */
export type RecordTab = 'trainings' | 'certificates' | 'policies'

/** The quick filter over the trainings tab. */
export type TrainingFilter = 'all' | 'completed' | 'in_progress' | 'not_started' | 'overdue'

import type { EmployeeTraining } from '../../../api/types'
import type { Period, RecordTab, TrainingFilter } from './types'

export type Tone = 'green' | 'amber' | 'red' | 'slate'

/** The colour of a training's status pill: passed green, failed red, under way amber, not started grey. Overdue is
 *  flagged beside the due date, so the pill keeps saying how far the training got. */
export function trainingTone(t: EmployeeTraining): Tone {
  if (t.status === 'completed') return 'green'
  if (t.attemptCount > 0) return 'red'
  return t.status === 'in_progress' ? 'amber' : 'slate'
}

/** The pill's words: "Enrolled" reads as "Not Started", the same as the quick filter that lists it. */
export const statusText = (t: EmployeeTraining) => (t.statusLabel === 'Enrolled' ? 'Not Started' : t.statusLabel)

/** "2.5 h", or a dash when the course has no duration. */
export const hoursText = (h?: number | null) => (h == null ? '-' : `${h} h`)

/** "85%", or null when there is no score. */
export const scoreText = (s?: number | null) => (s == null ? null : `${s}%`)

/** The address of an employee's record; the list's period goes with it, so the record shows the same trainings. */
export function recordPath(userId: number, period: Period): string {
  const q = new URLSearchParams(Object.entries(period).filter(([, v]) => v))
  const qs = q.toString()
  return `/reports/employee-history/${userId}${qs ? `?${qs}` : ''}`
}

export const LIST_PATH = '/reports/employee-history'

/** "Chenna Kesava" -> "CK", "chennakesava" -> "CH". */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean)
  if (words.length === 0) return '?'
  const letters = words.length > 1 ? words[0][0] + words[words.length - 1][0] : words[0].slice(0, 2)
  return letters.toUpperCase()
}

/** Which trainings each quick filter keeps. */
export const TRAINING_FILTERS: { value: TrainingFilter; label: string; keep: (t: EmployeeTraining) => boolean }[] = [
  { value: 'all', label: 'All', keep: () => true },
  { value: 'completed', label: 'Completed', keep: (t) => t.status === 'completed' },
  { value: 'in_progress', label: 'In Progress', keep: (t) => t.status === 'in_progress' },
  { value: 'not_started', label: 'Not Started', keep: (t) => t.status === 'enrolled' },
  { value: 'overdue', label: 'Overdue', keep: (t) => t.isOverdue },
]

export const asTrainingFilter = (v: string): TrainingFilter => TRAINING_FILTERS.find((f) => f.value === v)?.value ?? 'all'
export const asRecordTab = (v: string, hasPolicies: boolean): RecordTab =>
  v === 'certificates' || (v === 'policies' && hasPolicies) ? v : 'trainings'

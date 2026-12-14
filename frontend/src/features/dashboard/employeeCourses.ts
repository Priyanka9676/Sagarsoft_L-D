import dayjs, { type Dayjs } from 'dayjs'
import type { MyLearningItem } from '../../api/types'

/** The four states a course of the employee can be in, in the order every graph draws them. Colours: employee-home.css. */
export const STATES = [
  { key: 'completed', label: 'Completed' },
  { key: 'in_progress', label: 'In Progress' },
  { key: 'not_started', label: 'Not Started' },
  { key: 'expired', label: 'Expired' },
] as const

export type State = (typeof STATES)[number]['key']

export const stateOf = (i: MyLearningItem): State =>
  i.status === 'completed' ? 'completed' : i.isExpired ? 'expired' : i.status === 'in_progress' ? 'in_progress' : 'not_started'

/** The last day for the course: its own due date, else the end of the batch. */
export const dueOf = (i: MyLearningItem) => i.dueDate || i.endDate || null

/** The day the course stops being the employee's to do: when they finished it, else its last day. */
export const endOf = (i: MyLearningItem) => (i.status === 'completed' ? i.completedAt : dueOf(i))

/** The periods the dashboard can look back over: set lengths in months, everything, or the employee's own dates. */
export const PERIODS = [
  { label: '1 Month', value: '1m', months: 1 },
  { label: '2 Months', value: '2m', months: 2 },
  { label: '6 Months', value: '6m', months: 6 },
  { label: '1 Year', value: '1y', months: 12 },
  { label: 'All', value: 'all', months: null },
  { label: 'Custom', value: 'custom', months: null },
] as const

export type Period = (typeof PERIODS)[number]['value']
export interface Range { from: Dayjs; to: Dayjs }

/** The dates a period covers; null for everything. Six months and a year are whole calendar months, ending with this one. */
export function rangeOf(period: Period, custom: [Dayjs, Dayjs]): Range | null {
  if (period === 'custom') return { from: custom[0].startOf('day'), to: custom[1].endOf('day') }
  const months = PERIODS.find((p) => p.value === period)!.months
  if (!months) return null
  const today = dayjs().startOf('day')
  const from = months >= 6 ? today.startOf('month').subtract(months - 1, 'month') : today.subtract(months, 'month').add(1, 'day')
  return { from, to: today.endOf('day') }
}

/** The employee had the course at some time in the range: from the day it was assigned to the day it ended. */
export function inRange(i: MyLearningItem, range: Range | null) {
  if (!range) return true
  const open = i.status !== 'completed' && !i.isExpired
  const due = dueOf(i)
  // an open course is still theirs today, even past its due date
  const end = open ? (due && dayjs(due).isAfter(dayjs()) ? due : dayjs().toISOString()) : endOf(i)
  return (!i.assignedAt || !dayjs(i.assignedAt).isAfter(range.to)) && (!end || !dayjs(end).isBefore(range.from, 'day'))
}

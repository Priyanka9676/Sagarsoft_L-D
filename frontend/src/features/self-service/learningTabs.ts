import type { LearningTab } from '../../api/self'

export const LEARNING_TABS: { key: LearningTab; label: string }[] = [
  { key: 'assigned', label: 'All' },
  { key: 'not_started', label: 'Not Started' },
  { key: 'in_progress', label: 'In Progress' },
  { key: 'completed', label: 'Completed' },
  { key: 'expired', label: 'Expired' },
]

/** Narrows an untrusted `?tab=` / `?from=` value to a known My Learning tab (null when it is not one). */
export function parseLearningTab(value: string | null | undefined): LearningTab | null {
  return LEARNING_TABS.find((t) => t.key === value)?.key ?? null
}

/** My Learning URL for a tab; Assigned (every course) is the default and carries no param. */
export function learningTabPath(tab: LearningTab | null | undefined): string {
  return tab && tab !== 'assigned' ? `/my-learning?tab=${tab}` : '/my-learning'
}

/** Training Feedback page for a completed enrollment. */
export function feedbackPath(enrollmentId: number): string {
  return `/my-learning/${enrollmentId}/feedback`
}

/** Full-screen course player (where Start / Continue course lands); `from` remembers the My Learning tab the learner came from. */
export function coursePath(enrollmentId: number, from: LearningTab | null = null): string {
  return `/my-learning/${enrollmentId}/learn${from ? `?from=${from}` : ''}`
}

/** The course page with the outline (what closing the full-screen player returns to). */
export function courseOutlinePath(enrollmentId: number, from: LearningTab | null = null): string {
  return `/my-learning/${enrollmentId}${from ? `?from=${from}` : ''}`
}

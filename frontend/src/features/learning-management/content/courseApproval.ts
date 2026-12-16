import type { CourseApprovalStatus, CourseDetail } from '../../../api/types'

export const approvalOf = (c: CourseDetail): CourseApprovalStatus => c.approvalStatus ?? 'approved'

const LABELS = { draft: 'Draft', pending: 'Pending Approval', rejected: 'Rejected' }

/** An approved course is Active / Inactive; any other says where it is in approval. */
export function courseStateLabel(c: CourseDetail): string {
  const approval = approvalOf(c)
  return approval === 'approved' ? (c.status ?? 'Active') : LABELS[approval]
}

/** Modules and questions cannot be changed: the course is deactivated, or waiting for an approver's decision. */
export function isLocked(c: CourseDetail, canApprove: boolean): boolean {
  const approval = approvalOf(c)
  return approval === 'approved' ? c.status === 'Inactive' : approval === 'pending' && !canApprove
}

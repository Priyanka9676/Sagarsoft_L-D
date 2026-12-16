import { useState } from 'react'
import { Input } from 'antd'
import type { CourseApproval } from '../../../api/types'
import { ConfirmModal } from '../../../components/ui/ConfirmModal'
import { REASON_MAX, rejectionError } from '../validation'

/** Asks why a course is rejected; the author sees the reason. */
export function RejectCourseModal({ course, onReject, onClose }: {
  course: CourseApproval | null
  onReject: (course: CourseApproval, reason: string) => Promise<unknown>
  onClose: () => void
}) {
  const [reason, setReason] = useState('')
  const close = () => { setReason(''); onClose() }
  return (
    <ConfirmModal
      open={course !== null}
      title="Reject Course"
      okText="Reject"
      danger
      okDisabled={rejectionError(reason) !== null}
      onCancel={close}
      onConfirm={async () => {
        if (!course) return
        await onReject(course, reason.trim())
        close()
      }}
    >
      <p>Tell the author why {course?.name} is rejected.</p>
      <Input.TextArea aria-label="Rejection Reason" rows={3} maxLength={REASON_MAX} value={reason} onChange={(e) => setReason(e.target.value)} />
    </ConfirmModal>
  )
}

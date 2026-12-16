import { Button } from 'antd'
import { Link } from 'react-router-dom'
import { submitCourse, withdrawCourse } from '../../../api/learning'
import type { CourseDetail } from '../../../api/types'
import { useAuth } from '../../../auth/AuthContext'
import { P } from '../../../auth/privileges'
import { useMutation } from '../../../hooks/useMutation'
import { approvalOf } from './courseApproval'

const INACTIVE_NOTICE = 'This course is inactive. Re-activate it to make changes.'

const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/**
 * One line above the Modules / Quiz Questions lists saying where the course is: a draft (or rejected) course is sent
 * for approval from here once it has a module and a quiz question; a pending one can be withdrawn.
 */
export function ApprovalBar({ course, onChanged }: { course: CourseDetail; onChanged: () => void }) {
  const { has } = useAuth()
  const canApprove = has(P.courseApprove)
  const submit = useMutation((id: number) => submitCourse(id).finally(onChanged), { success: 'Course sent for approval.' })
  const withdraw = useMutation((id: number) => withdrawCourse(id).finally(onChanged), { success: 'Course withdrawn. It is a draft again.' })
  const approval = approvalOf(course)

  if (approval === 'approved') {
    return course.status === 'Inactive' ? <p className="small mb-2" role="note" style={{ color: 'var(--tone-b45309)' }}>{INACTIVE_NOTICE}</p> : null
  }

  const modules = (course.modules ?? []).filter((m) => m.status !== 'Inactive').length
  const questions = course.quizQuestionCount ?? 0
  const complete = modules > 0 && questions > 0
  const have = `${count(modules, 'module')}, ${count(questions, 'quiz question')}`
  const text = approval === 'pending'
    ? (canApprove ? 'Waiting for approval.' : 'Waiting for approval. It is locked until it is decided.')
    : approval === 'rejected'
      ? `Rejected${course.rejectionReason ? `: ${course.rejectionReason}` : ''}. Correct it, then send it again.`
      : complete
        ? `Draft with ${have}. Send it for approval when it is finished.`
        : `Draft with ${have}. Add at least one of each to send it for approval.`

  return (
    <div className="d-flex align-items-center justify-content-between gap-3 mb-2 flex-shrink-0" role="note">
      <span className="small text-truncate" title={text} style={{ color: 'var(--tone-b45309)' }}>{text}</span>
      {approval === 'pending' ? (
        canApprove
          ? <Link className="small flex-shrink-0" to="/approvals">Decide on Approvals</Link>
          : <Button size="small" loading={withdraw.busy} onClick={() => void withdraw.run(course.id)}>Withdraw</Button>
      ) : !canApprove && (
        <Button size="small" type="primary" disabled={!complete} loading={submit.busy} onClick={() => void submit.run(course.id)}>Send for Approval</Button>
      )}
    </div>
  )
}

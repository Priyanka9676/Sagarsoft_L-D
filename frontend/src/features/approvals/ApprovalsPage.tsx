import { useState } from 'react'
import { approveCourse, rejectCourse, submitCourse, withdrawCourse } from '../../api/learning'
import type { CourseApproval } from '../../api/types'
import { useAuth } from '../../auth/AuthContext'
import { P } from '../../auth/privileges'
import { ConfirmModal } from '../../components/ui/ConfirmModal'
import { ListCard } from '../../components/ui/ListCard'
import { ErrorBlock, LoadingBlock } from '../../components/ui/State'
import { useMutation } from '../../hooks/useMutation'
import { CountSegmented } from '../learning-management/adminParts'
import { ContentLook } from '../learning-management/content/ContentLook'
import { ContentCoursePreview } from '../learning-management/ContentCoursePreview'
import { Pager } from '../reports/reportUi'
import { CourseApprovalTable } from './components/CourseApprovalTable'
import { RejectCourseModal } from './components/RejectCourseModal'
import { useCourseApprovals } from './hooks/useCourseApprovals'
import { useCoursePreview } from './hooks/useCoursePreview'

/** New courses waiting to be published: approvers decide them, authors see where their own stand. */
export default function ApprovalsPage() {
  const { has } = useAuth()
  const canDecide = has(P.courseApprove)
  const list = useCourseApprovals()
  const preview = useCoursePreview()
  const [approving, setApproving] = useState<CourseApproval | null>(null)
  const [rejecting, setRejecting] = useState<CourseApproval | null>(null)
  // a refused decision (someone else decided it first) also reloads the list
  const approve = useMutation((c: CourseApproval) => approveCourse(c.courseId).finally(list.refetch), { success: 'Course approved. It is now published.' })
  const reject = useMutation((c: CourseApproval, reason: string) => rejectCourse(c.courseId, reason).finally(list.refetch), { success: 'Course rejected.' })
  const resubmit = useMutation((c: CourseApproval) => submitCourse(c.courseId).finally(list.refetch), { success: 'Course sent for approval again.' })
  const withdraw = useMutation((c: CourseApproval) => withdrawCourse(c.courseId).finally(list.refetch), { success: 'Course withdrawn. It is a draft again.' })

  const { data, loading, error } = list
  const counts = data?.counts
  const all = counts ? counts.pending + counts.approved + counts.rejected : null
  const rows = data?.items ?? []

  return (
    <ContentLook>
      <div className="admin-page lms-report">
        <ListCard className="audit-list wrap-heads">
          <div className="p-3">
            <CountSegmented
              label="Filter by Approval Status"
              value={list.status}
              onChange={(v) => list.set({ status: v })}
              options={[
                { value: '', label: 'All', count: all },
                { value: 'pending', label: 'Pending', count: counts?.pending ?? null },
                { value: 'approved', label: 'Approved', count: counts?.approved ?? null },
                { value: 'rejected', label: 'Rejected', count: counts?.rejected ?? null },
              ]}
            />
          </div>
          {loading && !data ? <LoadingBlock /> : error && !data ? <ErrorBlock error={error} onRetry={list.refetch} /> : (
            <>
              <CourseApprovalTable
                rows={rows}
                loading={loading}
                canDecide={canDecide}
                onView={(c) => preview.open(c.courseId)}
                onApprove={setApproving}
                onReject={setRejecting}
                onResubmit={(c) => resubmit.run(c)}
                onWithdraw={(c) => withdraw.run(c)}
              />
              <Pager
                page={data?.page ?? list.page}
                pageSize={data?.pageSize ?? list.pageSize}
                total={data?.total ?? 0}
                shown={rows.length}
                onPage={(p) => list.set({ page: String(p) })}
                onPageSize={(s) => list.set({ pageSize: String(s) })}
              />
            </>
          )}
        </ListCard>
      </div>
      <ConfirmModal
        open={approving !== null}
        title="Approve Course"
        okText="Approve"
        onCancel={() => setApproving(null)}
        onConfirm={async () => { if (approving) await approve.run(approving); setApproving(null) }}
      >
        Approving publishes {approving?.name}. Employees can then see it.
      </ConfirmModal>
      <RejectCourseModal course={rejecting} onReject={(c, reason) => reject.run(c, reason)} onClose={() => setRejecting(null)} />
      <ContentCoursePreview key={preview.course?.id ?? 'none'} course={preview.course} onClose={preview.close} />
    </ContentLook>
  )
}

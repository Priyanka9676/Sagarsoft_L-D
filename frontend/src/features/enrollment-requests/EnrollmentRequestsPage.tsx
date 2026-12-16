import { useState } from 'react'
import { Button, Input } from 'antd'
import { approveEnrollmentRequest, rejectEnrollmentRequest } from '../../api/learning'
import type { EnrollmentRequest } from '../../api/types'
import { useAuth } from '../../auth/AuthContext'
import { P } from '../../auth/privileges'
import { ConfirmModal } from '../../components/ui/ConfirmModal'
import { ListCard } from '../../components/ui/ListCard'
import { ErrorBlock, LoadingBlock } from '../../components/ui/State'
import { useMutation } from '../../hooks/useMutation'
import { rejectionError, REASON_MAX } from '../approvals/validation'
import { CountSegmented } from '../learning-management/adminParts'
import { ContentLook } from '../learning-management/content/ContentLook'
import { Pager } from '../reports/reportUi'
import { RequestTable } from './components/RequestTable'
import { ScheduleRequestsModal } from './components/ScheduleRequestsModal'
import { useEnrollmentRequests } from './hooks/useEnrollmentRequests'

/** Employees asking to be enrolled: a manager decides for their team, a scheduler puts the approved ones in a batch. */
export default function EnrollmentRequestsPage() {
  const { has } = useAuth()
  const schedules = has(P.batchManage)
  const list = useEnrollmentRequests()
  const [selected, setSelected] = useState<EnrollmentRequest[]>([])
  const [scheduling, setScheduling] = useState(false)
  const [rejecting, setRejecting] = useState<EnrollmentRequest | null>(null)
  const [reason, setReason] = useState('')
  const reload = () => { setSelected([]); list.refetch() }
  // a refused decision (someone else decided it first) also reloads the list
  const approve = useMutation((r: EnrollmentRequest) => approveEnrollmentRequest(r.id).finally(reload), { success: 'Request approved.' })
  const reject = useMutation((r: EnrollmentRequest, why: string) => rejectEnrollmentRequest(r.id, why).finally(reload), { success: 'Request rejected.' })
  const closeReject = () => { setRejecting(null); setReason('') }

  const { data, loading, error } = list
  const counts = data?.counts
  const rows = data?.items ?? []
  const all = counts ? Object.values(counts).reduce((a, b) => a + b, 0) : null

  return (
    <ContentLook>
      <div className="admin-page lms-report">
        <ListCard className="audit-list wrap-heads">
          <div className="p-3 d-flex flex-wrap align-items-center justify-content-between gap-2">
            <CountSegmented
              label="Filter by Request Status"
              value={list.status}
              onChange={(v) => { setSelected([]); list.set({ status: v }) }}
              options={[
                { value: '', label: 'All', count: all },
                { value: 'waiting_manager', label: 'Waiting for Manager', count: counts?.waiting_manager ?? null },
                { value: 'waiting_batch', label: 'Waiting for Batch', count: counts?.waiting_batch ?? null },
                { value: 'scheduled', label: 'In a Batch', count: counts?.scheduled ?? null },
                { value: 'rejected', label: 'Rejected', count: counts?.rejected ?? null },
              ]}
            />
            <div className="d-flex gap-2">
              {list.courseId && <Button type="link" onClick={() => { setSelected([]); list.set({ courseId: '' }) }}>Show All Courses</Button>}
              {schedules && (
                <Button type="primary" disabled={!selected.length} onClick={() => setScheduling(true)}>
                  Create Batch{selected.length ? ` (${selected.length})` : ''}
                </Button>
              )}
            </div>
          </div>
          {loading && !data ? <LoadingBlock /> : error && !data ? <ErrorBlock error={error} onRetry={list.refetch} /> : (
            <>
              <RequestTable
                rows={rows}
                loading={loading}
                selected={selected}
                onSelect={schedules ? setSelected : undefined}
                onApprove={(r) => approve.run(r)}
                onReject={setRejecting}
              />
              <Pager
                page={data?.page ?? list.page}
                pageSize={data?.pageSize ?? list.pageSize}
                total={data?.total ?? 0}
                shown={rows.length}
                onPage={(p) => { setSelected([]); list.set({ page: String(p) }) }}
                onPageSize={(s) => { setSelected([]); list.set({ pageSize: String(s) }) }}
              />
            </>
          )}
        </ListCard>
      </div>
      <ConfirmModal
        open={rejecting !== null}
        title="Reject Request"
        okText="Reject"
        danger
        okDisabled={rejectionError(reason) !== null}
        onCancel={closeReject}
        onConfirm={async () => { if (rejecting) await reject.run(rejecting, reason.trim()); closeReject() }}
      >
        <p>Tell {rejecting?.employeeName} why the request for {rejecting?.courseName} is rejected.</p>
        <Input.TextArea aria-label="Rejection Reason" rows={3} maxLength={REASON_MAX} value={reason} onChange={(e) => setReason(e.target.value)} />
      </ConfirmModal>
      {scheduling && selected.length > 0 && (
        <ScheduleRequestsModal requests={selected} onClose={() => setScheduling(false)} onCreated={() => { setScheduling(false); reload() }} />
      )}
    </ContentLook>
  )
}

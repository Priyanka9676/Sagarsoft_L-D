import { useState, type ReactNode } from 'react'
import { Button, Drawer } from 'antd'
import { CalendarCheck, CalendarDays, Check, CheckCircle2, Layers, Timer, Users, X } from 'lucide-react'
import { getBatch } from '../../api/learning'
import { useAuth } from '../../auth/AuthContext'
import { P } from '../../auth/privileges'
import { ErrorBlock, LoadingBlock } from '../../components/ui/State'
import { TruncatedText } from '../../components/ui/TruncatedText'
import { useQuery } from '../../hooks/useQuery'
import { formatDay, StatusPill, type PillTone } from './adminParts'
import { BatchDecisionModal, type BatchDecision } from './BatchDecisionModal'
import { ContentTable } from './content/ContentTable'

const BATCH_STATUS: Record<string, { tone: PillTone; label: string }> = {
  scheduled: { tone: 'blue', label: 'Scheduled' },
  pending_approval: { tone: 'amber', label: 'Pending Approval' },
  rejected: { tone: 'red', label: 'Rejected' },
}
const LEARNER_STATUS: Record<string, { tone: PillTone; label: string }> = {
  completed: { tone: 'green', label: 'Completed' },
  in_progress: { tone: 'amber', label: 'In Progress' },
  enrolled: { tone: 'grey', label: 'Not Started' },
}

/** One fact of the batch: its icon, the label, and the value under it. */
function Fact({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) {
  return (
    <div className="batch-fact">
      <span className="batch-fact-icon" aria-hidden="true">{icon}</span>
      <div className="min-w-0 flex-grow-1">
        <div className="batch-fact-label">{label}</div>
        <div className="batch-fact-value">{children}</div>
      </div>
    </div>
  )
}

const cell = (v?: string | null) => (v ? <TruncatedText>{v}</TruncatedText> : <span className="tenant-muted">-</span>)

export function BatchDetailDrawer({ batchId, onClose, onChanged }: { batchId: string | null; onClose: () => void; onChanged: () => void }) {
  const { has } = useAuth()
  const batch = useQuery((s) => getBatch(batchId!, s), `batch-${batchId}`, !!batchId)
  const { loading, error, refetch } = batch
  // useQuery keeps the previous result while a new key loads: that was the last batch opened, not this one, so it is not shown
  const data = batch.data?.batchId === batchId ? batch.data : undefined
  const [action, setAction] = useState<BatchDecision | null>(null)

  const canDecide = has(P.batchApprove) && data?.status === 'pending_approval'
  const status = data && (BATCH_STATUS[data.status] ?? { tone: 'grey' as const, label: data.status })
  const completedPct = data?.memberCount ? (100 * data.completedCount) / data.memberCount : 0

  return (
    <Drawer
      open={!!batchId}
      onClose={onClose}
      size={720}
      rootClassName="batch-drawer"
      closable={{ placement: 'end' }}
      destroyOnHidden
      title={
        <div className="batch-drawer-head">
          <span className="batch-drawer-icon" aria-hidden="true"><Layers size={20} /></span>
          <div className="min-w-0">
            <div className="batch-drawer-name">{data?.name ?? 'Batch'}</div>
            {data && <div className="batch-drawer-course">{data.courseName}</div>}
          </div>
        </div>
      }
      footer={canDecide && (
        <div className="d-flex justify-content-end gap-2">
          <Button danger icon={<X size={14} />} onClick={() => setAction('reject')}>Reject</Button>
          <Button type="primary" icon={<Check size={14} />} onClick={() => setAction('approve')}>Approve</Button>
        </div>
      )}
    >
      {loading && !data ? <LoadingBlock /> : error && !data ? <ErrorBlock error={error} onRetry={refetch} /> : data && (
        <>
          <div className="batch-drawer-status">
            <span className="batch-fact-label">Status</span>
            {status && <StatusPill tone={status.tone}>{status.label}</StatusPill>}
          </div>
          {data.status === 'rejected' && (
            <div className="batch-drawer-reason">
              <div className="batch-drawer-reason-label">Rejection Reason</div>
              <div style={{ whiteSpace: 'pre-wrap' }}>{data.rejectionReason || '-'}</div>
            </div>
          )}
          <div className="batch-facts">
            <Fact icon={<CalendarDays size={16} />} label="Start">{formatDay(data.startDate)}</Fact>
            <Fact icon={<CalendarCheck size={16} />} label="End">{formatDay(data.endDate)}</Fact>
            <Fact icon={<Timer size={16} />} label="Due">{data.dueDate ? formatDay(data.dueDate) : '-'}</Fact>
            <Fact icon={<CheckCircle2 size={16} />} label="Completed">
              {data.completedCount} of {data.memberCount}
              <div className="tenant-bar batch-fact-bar"><div className="tenant-bar-fill" style={{ width: `${completedPct}%` }} /></div>
            </Fact>
          </div>
          <div className="batch-drawer-section">
            <Users size={16} aria-hidden="true" /> Learners <span className="batch-drawer-count">{data.members.length}</span>
          </div>
          <div className="batch-drawer-table">
            <ContentTable
              rowKey="userId"
              dataSource={data.members}
              scroll={{ x: 620 }}
              locale={{ emptyText: 'No learners in this batch.' }}
              pagination={{ pageSize: 10, hideOnSinglePage: true }}
              columns={[
                { title: 'Name', width: '26%', dataIndex: 'name', render: cell },
                { title: 'ID', width: '14%', dataIndex: 'employeeCode', render: cell },
                { title: 'Department', width: '22%', dataIndex: 'department', render: cell },
                { title: 'Location', width: '18%', dataIndex: 'location', render: cell },
                {
                  title: 'Status',
                  width: '20%',
                  className: 'col-center',
                  dataIndex: 'enrollmentStatus',
                  render: (s?: string) => (s ? <StatusPill tone={LEARNER_STATUS[s]?.tone ?? 'grey'}>{LEARNER_STATUS[s]?.label ?? s}</StatusPill> : <span className="tenant-muted">-</span>),
                },
              ]}
            />
          </div>
        </>
      )}

      <BatchDecisionModal
        batchId={batchId}
        action={action}
        onClose={() => setAction(null)}
        onDone={() => { refetch(); onChanged() }}
      />
    </Drawer>
  )
}

import { Tooltip } from 'antd'
import type { EnrollmentRequest, RequestStatus } from '../../../api/types'
import { TruncatedText } from '../../../components/ui/TruncatedText'
import { ADMIN_TIP, RowAction, StatusPill, WhoWhen, type PillTone } from '../../learning-management/adminParts'
import { ContentTable } from '../../learning-management/content/ContentTable'

const STATUS: Record<RequestStatus, { tone: PillTone; label: string }> = {
  waiting_manager: { tone: 'amber', label: 'Waiting for Manager' },
  waiting_batch: { tone: 'blue', label: 'Waiting for Batch' },
  scheduled: { tone: 'green', label: 'In a Batch' },
  rejected: { tone: 'red', label: 'Rejected' },
  cancelled: { tone: 'grey', label: 'Cancelled' },
}

/** `selected` / `onSelect`: the scheduler ticks the people to put in one batch (one course at a time). */
export function RequestTable({ rows, loading, selected, onSelect, onApprove, onReject }: {
  rows: EnrollmentRequest[]
  loading: boolean
  selected?: EnrollmentRequest[]
  onSelect?: (rows: EnrollmentRequest[]) => void
  onApprove: (row: EnrollmentRequest) => void
  onReject: (row: EnrollmentRequest) => void
}) {
  const course = selected?.[0]?.courseId
  return (
    <ContentTable<EnrollmentRequest>
      rowKey="id"
      dataSource={rows}
      loading={loading}
      locale={{ emptyText: 'No course requests.' }}
      pagination={false}
      scroll={{ x: 1040 }}
      rowSelection={onSelect && {
        selectedRowKeys: (selected ?? []).map((r) => r.id),
        onChange: (_: unknown, picked: EnrollmentRequest[]) => onSelect(picked),
        hideSelectAll: true,
        getCheckboxProps: (r: EnrollmentRequest) => ({
          disabled: r.status !== 'waiting_batch' || (course != null && r.courseId !== course),
          'aria-label': `Select ${r.employeeName} for ${r.courseName}`,
        }),
      }}
      columns={[
        {
          title: 'Employee', width: '22%', key: 'employee',
          render: (_: unknown, r: EnrollmentRequest) => (
            <div className="min-w-0">
              <TruncatedText>{r.employeeName}</TruncatedText>
              <div className="admin-schedule-days">{[r.employeeCode, r.designation].filter(Boolean).join(' · ')}</div>
            </div>
          ),
        },
        {
          title: 'Course', width: '22%', key: 'course',
          render: (_: unknown, r: EnrollmentRequest) => (
            <div className="min-w-0">
              <TruncatedText>{r.courseName}</TruncatedText>
              <div className="admin-schedule-days">{r.courseCode}</div>
              {r.note && <div className="admin-schedule-days">“{r.note}”</div>}
            </div>
          ),
        },
        {
          title: 'Band & Grade', width: '14%', key: 'grade',
          render: (_: unknown, r: EnrollmentRequest) => (
            <div>
              <span className="tenant-muted">{[r.band, r.grade].filter(Boolean).join(' ') || '—'}</span>
              {r.matchesCourse != null && <div className="admin-schedule-days">{r.matchesCourse ? 'Matches course' : 'Outside course grades'}</div>}
            </div>
          ),
        },
        { title: 'Requested', width: '12%', key: 'requested', render: (_: unknown, r: EnrollmentRequest) => <WhoWhen at={r.requestedAt} by={r.managerName ? `Manager: ${r.managerName}` : 'No manager'} /> },
        {
          title: 'Status', width: '18%', className: 'col-center', key: 'status',
          render: (_: unknown, r: EnrollmentRequest) => (
            <div className="admin-status-cell">
              <StatusPill tone={STATUS[r.status].tone}>{STATUS[r.status].label}</StatusPill>
              {r.status === 'rejected' && r.rejectionReason && (
                <Tooltip title={r.rejectionReason} rootClassName={ADMIN_TIP}>
                  <span className="admin-reason"><span className="admin-reason-label">Reason:</span> {r.rejectionReason}</span>
                </Tooltip>
              )}
            </div>
          ),
        },
        {
          title: 'Action', width: 130, className: 'col-center', key: 'action',
          render: (_: unknown, r: EnrollmentRequest) => (
            <div className="admin-row-actions">
              <RowAction kind="approve" label={`Approve ${r.employeeName} for ${r.courseName}`} disabled={!r.canApprove} onClick={() => onApprove(r)} />
              <RowAction kind="reject" label={`Reject ${r.employeeName} for ${r.courseName}`} disabled={!r.canReject} onClick={() => onReject(r)} />
            </div>
          ),
        },
      ]}
    />
  )
}

import { Button, Tooltip } from 'antd'
import { Link } from 'react-router-dom'
import type { CourseApproval } from '../../../api/types'
import { TruncatedText } from '../../../components/ui/TruncatedText'
import { ADMIN_TIP, RowAction, StatusPill, WhoWhen, type PillTone } from '../../learning-management/adminParts'
import { ContentTable } from '../../learning-management/content/ContentTable'

const STATUS: Record<CourseApproval['status'], { tone: PillTone; label: string }> = {
  pending: { tone: 'amber', label: 'Pending Approval' },
  approved: { tone: 'green', label: 'Approved' },
  rejected: { tone: 'red', label: 'Rejected' },
}

/** An approver gets view / approve / reject; an author withdraws a pending course or corrects a rejected one. */
export function CourseApprovalTable({ rows, loading, canDecide, onView, onApprove, onReject, onResubmit, onWithdraw }: {
  rows: CourseApproval[]
  loading: boolean
  canDecide: boolean
  onView: (row: CourseApproval) => void
  onApprove: (row: CourseApproval) => void
  onReject: (row: CourseApproval) => void
  onResubmit: (row: CourseApproval) => void
  onWithdraw: (row: CourseApproval) => void
}) {
  return (
    <ContentTable<CourseApproval>
      rowKey="courseId"
      dataSource={rows}
      loading={loading}
      locale={{ emptyText: canDecide ? 'No courses waiting for approval.' : 'You have not sent any course for approval.' }}
      pagination={false}
      scroll={{ x: 1040 }}
      columns={[
        {
          title: 'Course', width: '20%', key: 'course',
          render: (_: unknown, c: CourseApproval) => (
            <div className="min-w-0">
              <TruncatedText>{c.name}</TruncatedText>
              <div className="admin-schedule-days">{c.code} · {c.category}</div>
            </div>
          ),
        },
        {
          title: 'Content', width: '13%', key: 'content',
          // one line each, so the column stays inside its width on narrower screens and never runs into "Requested"
          render: (_: unknown, c: CourseApproval) => (
            <div className="tenant-muted">
              <div>{c.moduleCount} module{c.moduleCount === 1 ? '' : 's'}</div>
              <div>{c.questionCount} question{c.questionCount === 1 ? '' : 's'}</div>
            </div>
          ),
        },
        { title: 'Requested', width: '13%', key: 'requested', render: (_: unknown, c: CourseApproval) => <WhoWhen at={c.requestedAt} by={c.requestedBy} /> },
        { title: 'Decision', width: '13%', key: 'decision', render: (_: unknown, c: CourseApproval) => <WhoWhen at={c.decidedAt} by={c.decidedBy} /> },
        {
          title: 'Approval Status', width: '18%', className: 'col-center', key: 'status',
          render: (_: unknown, c: CourseApproval) => (
            <div className="admin-status-cell">
              <StatusPill tone={STATUS[c.status].tone}>{STATUS[c.status].label}</StatusPill>
              {c.status === 'rejected' && c.rejectionReason && (
                <Tooltip title={c.rejectionReason} rootClassName={ADMIN_TIP}>
                  <span className="admin-reason"><span className="admin-reason-label">Reason:</span> {c.rejectionReason}</span>
                </Tooltip>
              )}
            </div>
          ),
        },
        {
          title: 'Action', width: 200, className: 'col-center', key: 'action',
          render: (_: unknown, c: CourseApproval) => (
            <div className="admin-row-actions">
              <RowAction kind="view" label={`View course ${c.name}`} onClick={() => onView(c)} />
              {canDecide ? (
                <>
                  {/* only a course with a module and a quiz question can be approved */}
                  <RowAction kind="approve" label={`Approve course ${c.name}`} disabled={c.status !== 'pending' || c.moduleCount === 0 || c.questionCount === 0} onClick={() => onApprove(c)} />
                  <RowAction kind="reject" label={`Reject course ${c.name}`} disabled={c.status !== 'pending'} onClick={() => onReject(c)} />
                </>
              ) : c.status === 'pending' ? (
                <Button size="small" onClick={() => onWithdraw(c)}>Withdraw</Button>
              ) : c.status === 'rejected' && (
                <>
                  <Link to={`/course-content?tab=modules&course=${c.courseId}`}>Edit</Link>
                  <Button size="small" onClick={() => onResubmit(c)}>Send Again</Button>
                </>
              )}
            </div>
          ),
        },
      ]}
    />
  )
}

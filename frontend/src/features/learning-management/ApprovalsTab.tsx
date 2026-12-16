import { useMemo, useState } from 'react'
import { Tooltip } from 'antd'
import { Select } from '../../components/ui/Select'
import { asItems } from '../../api/client'
import { getSettings } from '../../api/admin'
import { listBatchApprovals, listCourses } from '../../api/learning'
import type { BatchApproval, BatchSummary } from '../../api/types'
import { useAuth } from '../../auth/AuthContext'
import { P } from '../../auth/privileges'
import { ListCard } from '../../components/ui/ListCard'
import { ErrorBlock, LoadingBlock } from '../../components/ui/State'
import { PillToolbar } from '../../components/ui/Toolbar'
import { TruncatedText } from '../../components/ui/TruncatedText'
import { useQuery } from '../../hooks/useQuery'
import { useUrlFilters } from '../../hooks/useUrlFilters'
import { Pager } from '../reports/reportUi'
import { ADMIN_TIP, ApprovalBanner, CountSegmented, RowAction, ScheduleCell, StatusPill, WhoWhen, type PillTone } from './adminParts'
import { BatchDecisionModal, type BatchDecision } from './BatchDecisionModal'
import { batchMatches } from './BatchesTab'
import { BatchDetailDrawer } from './BatchDetailDrawer'
import { ContentTable } from './content/ContentTable'

const STATUS: Record<string, { tone: PillTone; label: string }> = {
  scheduled: { tone: 'green', label: 'Approved' }, // an approved batch is a scheduled one
  pending_approval: { tone: 'amber', label: 'Pending Approval' },
  rejected: { tone: 'red', label: 'Rejected' },
}

/**
 * LMS Admin > Approvals: every decision (pending, approved, rejected), for anyone who can manage batches. The eye
 * (batch.manage) opens the batch's side panel; the tick and cross (batch.approve) approve or reject a pending batch, and
 * are not shown at all without that privilege.
 */
export function ApprovalsTab({ summary, onChanged, onOpenSettings }: { summary?: BatchSummary; onChanged?: () => void; onOpenSettings?: () => void }) {
  const { values, set, page, pageSize } = useUrlFilters({ courseId: '', status: '' })
  const { has } = useAuth()
  // eye: batch.manage (viewing a batch); tick and cross: batch.approve (deciding it)
  const canView = has(P.batchManage)
  const canDecide = has(P.batchApprove)
  // its own list: only the batches that went through approval, with who requested / decided them (the Batches tab lists them all)
  const query = { courseId: values.courseId, status: values.status, page, pageSize }
  const [reload, setReload] = useState(0)
  const { data, loading, error, refetch } = useQuery((signal) => listBatchApprovals(query, signal), JSON.stringify(query) + reload)
  const courses = useQuery(listCourses, 'courses')
  // Whether approval is on, for the strip above the list. Reading settings needs settings.manage, so without it the strip
  // keeps its neutral wording. The read is cached: the Settings tab reuses it instead of asking again.
  const settings = useQuery(getSettings, 'settings', has(P.settingsManage))
  const [openId, setOpenId] = useState<string | null>(null)
  const [decision, setDecision] = useState<{ batchId: string; action: BatchDecision } | null>(null)
  const [search, setSearch] = useState('')
  const refresh = () => { setReload((r) => r + 1); onChanged?.() } // an approve / reject also moves the pill counts
  const rows = useMemo(() => (data?.items ?? []).filter((b) => batchMatches(b, search)), [data, search])

  return (
    <>
      <ApprovalBanner approvalRequired={settings.data?.batchApprovalRequired} onOpenSettings={onOpenSettings} />
      <ListCard className="audit-list wrap-heads">
        <PillToolbar
          query={search}
          onQueryChange={setSearch}
          searchPlaceholder="Search batch"
          searchLabel="Search Batches"
          extra={
            <Select
              size="small"
              aria-label="Filter by Course"
              showSearch
              optionFilterProp="label"
              style={{ width: 170 }}
              value={values.courseId}
              onChange={(v) => set({ courseId: v })}
              options={[{ value: '', label: 'All Courses' }, ...asItems(courses.data).map((c) => ({ value: String(c.id), label: c.name }))]}
            />
          }
        >
          <CountSegmented
            label="Filter by Approval Status"
            value={values.status}
            onChange={(v) => set({ status: v })}
            options={[
              { value: '', label: 'All', count: summary?.totalApprovals ?? null },
              { value: 'pending_approval', label: 'Pending', count: summary?.totalPending ?? null },
              { value: 'scheduled', label: 'Approved', count: summary?.totalApproved ?? null },
              { value: 'rejected', label: 'Rejected', count: summary?.totalRejected ?? null },
            ]}
          />
        </PillToolbar>
        {loading && !data ? <LoadingBlock /> : error && !data ? <ErrorBlock error={error} onRetry={refetch} /> : (
          <>
            <div className="report-split">
              <div className="report-split-table">
                <ContentTable<BatchApproval>
                  rowKey="batchId"
                  dataSource={rows}
                  loading={loading}
                  locale={{ emptyText: 'No batch approvals yet.' }}
                  pagination={false}
                  scroll={{ x: 1040 }}
                  rowClassName={() => (canView ? 'report-row' : '')}
                  onRow={(b) => (canView ? { onClick: () => setOpenId(b.batchId) } : {})}
                  columns={[
                    { title: 'Batch', width: '12%', dataIndex: 'name', render: (v: string) => <TruncatedText>{v}</TruncatedText> },
                    { title: 'Course', width: '13%', dataIndex: 'courseName', render: (v: string) => <TruncatedText>{v}</TruncatedText> },
                    { title: 'Schedule', width: '19%', key: 'schedule', render: (_: unknown, b: BatchApproval) => <ScheduleCell start={b.startDate} end={b.endDate} /> },
                    { title: 'Learners', width: '9%', className: 'col-center', dataIndex: 'memberCount', render: (v: number) => <span className="tenant-muted">{v}</span> },
                    { title: 'Requested', width: '11%', key: 'requested', render: (_: unknown, b: BatchApproval) => <WhoWhen at={b.requestedAt} by={b.requestedBy} /> },
                    // the decision's date and person: also what a rejection records; a dash while the batch is pending
                    { title: 'Decision', width: '11%', key: 'decision', render: (_: unknown, b: BatchApproval) => <WhoWhen at={b.approvedAt} by={b.approvedBy} /> },
                    {
                      title: 'Approval Status',
                      width: '15%',
                      className: 'col-center',
                      dataIndex: 'status',
                      // a rejected batch also shows why, under its pill (two lines at most; the whole reason is in the tooltip)
                      render: (s: string, b: BatchApproval) => (
                        <div className="admin-status-cell">
                          <StatusPill tone={STATUS[s]?.tone ?? 'grey'}>{STATUS[s]?.label ?? s}</StatusPill>
                          {s === 'rejected' && b.rejectionReason && (
                            <Tooltip title={b.rejectionReason} rootClassName={ADMIN_TIP}>
                              <span className="admin-reason"><span className="admin-reason-label">Reason:</span> {b.rejectionReason}</span>
                            </Tooltip>
                          )}
                        </div>
                      ),
                    },
                    {
                      title: 'Action',
                      width: 140,
                      className: 'col-center',
                      key: 'action',
                      render: (_: unknown, b: BatchApproval) => (
                        // approving or rejecting must not also open the batch
                        <div className="admin-row-actions" onClick={(e) => e.stopPropagation()}>
                          {canView && <RowAction kind="view" label={`View batch ${b.name}`} onClick={() => setOpenId(b.batchId)} />}
                          {/* always shown to approvers; once a batch is approved or rejected the decision is final, so both stay but are disabled */}
                          {canDecide && (
                            <>
                              <RowAction kind="approve" label={`Approve batch ${b.name}`} disabled={b.status !== 'pending_approval'} onClick={() => setDecision({ batchId: b.batchId, action: 'approve' })} />
                              <RowAction kind="reject" label={`Reject batch ${b.name}`} disabled={b.status !== 'pending_approval'} onClick={() => setDecision({ batchId: b.batchId, action: 'reject' })} />
                            </>
                          )}
                        </div>
                      ),
                    },
                  ]}
                />
              </div>
            </div>
            <Pager
              page={data?.page ?? page}
              pageSize={data?.pageSize ?? pageSize}
              total={data?.total ?? 0}
              shown={rows.length}
              onPage={(p) => set({ page: String(p) })}
              onPageSize={(s) => set({ pageSize: String(s) })}
            />
          </>
        )}
      </ListCard>
      <BatchDecisionModal batchId={decision?.batchId ?? null} action={decision?.action ?? null} onClose={() => setDecision(null)} onDone={refresh} />
      <BatchDetailDrawer batchId={openId} onClose={() => setOpenId(null)} onChanged={refresh} />
    </>
  )
}

import { useMemo, useState } from 'react'
import { Button } from 'antd'
import { Select } from '../../components/ui/Select'
import { CalendarDays, CheckCircle2, Layers, Plus, Users } from 'lucide-react'
import { asItems } from '../../api/client'
import { listBatches, listCourses } from '../../api/learning'
import type { Batch, BatchSummary } from '../../api/types'
import { useAuth } from '../../auth/AuthContext'
import { P } from '../../auth/privileges'
import { ListCard } from '../../components/ui/ListCard'
import { StatCard, StatGrid } from '../../components/ui/StatCard'
import { ErrorBlock, LoadingBlock } from '../../components/ui/State'
import { PillToolbar } from '../../components/ui/Toolbar'
import { TruncatedText } from '../../components/ui/TruncatedText'
import { useQuery } from '../../hooks/useQuery'
import { useUrlFilters } from '../../hooks/useUrlFilters'
import { Pager } from '../reports/reportUi'
import { formatDay, RowAction, ScheduleCell, StatusPill, UsageCell, type PillTone } from './adminParts'
import { BatchDetailDrawer } from './BatchDetailDrawer'
import { ContentTable } from './content/ContentTable'
import { CreateBatchModal } from './CreateBatchModal'

const STATUS: Record<string, { tone: PillTone; label: string }> = {
  scheduled: { tone: 'blue', label: 'Scheduled' },
  pending_approval: { tone: 'amber', label: 'Pending Approval' },
  rejected: { tone: 'red', label: 'Rejected' },
}

/** The text a batch row is searched by (the list endpoint has no search parameter, so this filters the loaded page). */
export const batchMatches = (b: Batch, q: string) => !q || b.name.toLowerCase().includes(q.toLowerCase())

/** Laid out like the Learning Progress Report: search and action on top, the filters below, one-line rows, its footer. */
export function BatchesTab({ summary, onChanged }: { summary?: BatchSummary; onChanged?: () => void }) {
  const { values, set, page, pageSize } = useUrlFilters({ courseId: '', status: '' })
  const { has } = useAuth()
  const query = { courseId: values.courseId, status: values.status, page, pageSize }
  const [reload, setReload] = useState(0)
  const { data, loading, error, refetch } = useQuery((signal) => listBatches(query, signal), JSON.stringify(query) + reload)
  const courses = useQuery(listCourses, 'courses')
  const [createOpen, setCreateOpen] = useState(false)
  const [openId, setOpenId] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const refresh = () => { setReload((r) => r + 1); onChanged?.() } // a new / approved / rejected batch also moves the KPIs
  const rows = useMemo(() => (data?.items ?? []).filter((b) => batchMatches(b, search)), [data, search])
  const canView = has(P.batchManage)

  return (
    <>
      {/* the KPIs come from the batch summary read by LmsAdminPage; a placeholder shows until it has loaded, never a made-up 0 */}
      <StatGrid>
        <StatCard icon={<Layers size={20} />} label="Total Batches" value={summary?.totalBatches} tone="purple" />
        <StatCard icon={<CalendarDays size={20} />} label="Scheduled" value={summary?.totalScheduled} tone="blue" />
        <StatCard icon={<Users size={20} />} label="Learners Enrolled" value={summary?.totalLearners} tone="amber" />
        <StatCard icon={<CheckCircle2 size={20} />} label="Completion Rate" value={summary ? `${summary.completionRate}%` : null} tone="green" />
      </StatGrid>
      <ListCard className="audit-list wrap-heads">
        <PillToolbar
          query={search}
          onQueryChange={setSearch}
          searchPlaceholder="Search batch"
          searchLabel="Search Batches"
          extra={has(P.batchManage) && <Button type="primary" icon={<Plus size={14} />} onClick={() => setCreateOpen(true)}>Create Schedule</Button>}
        >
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
          <Select
            size="small"
            aria-label="Filter by Status"
            style={{ width: 170 }}
            value={values.status}
            onChange={(v) => set({ status: v })}
            options={[
              { value: '', label: 'All Statuses' },
              { value: 'pending_approval', label: 'Pending Approval' },
              { value: 'scheduled', label: 'Scheduled' },
              { value: 'rejected', label: 'Rejected' },
            ]}
          />
        </PillToolbar>
        {loading && !data ? <LoadingBlock /> : error && !data ? <ErrorBlock error={error} onRetry={refetch} /> : (
          <>
            <div className="report-split">
              <div className="report-split-table">
                <ContentTable<Batch>
                  rowKey="batchId"
                  dataSource={rows}
                  loading={loading}
                  locale={{ emptyText: 'No batches yet. Create one to enrol learners.' }}
                  pagination={false}
                  scroll={{ x: 1000 }}
                  rowClassName={() => (canView ? 'report-row' : '')}
                  onRow={(b) => (canView ? { onClick: () => setOpenId(b.batchId) } : {})}
                  columns={[
                    { title: 'Batch', width: '15%', dataIndex: 'name', render: (v: string) => <TruncatedText>{v}</TruncatedText> },
                    { title: 'Course', width: '19%', dataIndex: 'courseName', render: (v: string) => <TruncatedText>{v}</TruncatedText> },
                    { title: 'Schedule', width: '19%', key: 'schedule', render: (_: unknown, b: Batch) => <ScheduleCell start={b.startDate} end={b.endDate} /> },
                    { title: 'Due Date', width: '10%', dataIndex: 'dueDate', render: (v?: string | null) => <span className="tenant-muted text-nowrap">{v ? formatDay(v) : '-'}</span> },
                    { title: 'Learners', width: '8%', className: 'col-center', dataIndex: 'memberCount', render: (v: number) => <span className="tenant-muted">{v}</span> },
                    {
                      title: 'Completion', width: '13%', className: 'col-center', key: 'completion',
                      render: (_: unknown, b: Batch) => <UsageCell pct={b.memberCount ? (100 * b.completedCount) / b.memberCount : 0} note={`${b.completedCount} of ${b.memberCount}`} />,
                    },
                    { title: 'Status', width: '16%', className: 'col-center', dataIndex: 'status', render: (s: string) => <StatusPill tone={STATUS[s]?.tone ?? 'grey'}>{STATUS[s]?.label ?? s}</StatusPill> },
                    // the row opens the batch too; the click on this button reaches it
                    { title: 'Action', width: 90, className: 'col-center', key: 'action', render: (_: unknown, b: Batch) => canView && <RowAction kind="view" label={`View batch ${b.name}`} onClick={() => setOpenId(b.batchId)} /> },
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
      {has(P.batchManage) && <CreateBatchModal open={createOpen} onClose={() => setCreateOpen(false)} onCreated={(id) => { setCreateOpen(false); refresh(); setOpenId(id) }} />}
      <BatchDetailDrawer batchId={openId} onClose={() => setOpenId(null)} onChanged={refresh} />
    </>
  )
}

import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Segmented } from 'antd'
import { Select } from '../../components/ui/Select'
import { ArrowLeft, Bell } from 'lucide-react'
import { participationReport, sendReminders } from '../../api/reports'
import type { ParticipationDim, ParticipationRow, ParticipationView } from '../../api/types'
import { useAuth } from '../../auth/AuthContext'
import { P } from '../../auth/privileges'
import { ConfirmModal } from '../../components/ui/ConfirmModal'
import { ListCard } from '../../components/ui/ListCard'
import { ErrorBlock, LoadingBlock } from '../../components/ui/State'
import { PillToolbar } from '../../components/ui/Toolbar'
import { useNotify } from '../../hooks/useNotify'
import { useQuery } from '../../hooks/useQuery'
import { useUrlFilters } from '../../hooks/useUrlFilters'
import { ContentTable } from '../learning-management/content/ContentTable'
import { fmtDate, matches, Pager, PeriodFilter, ReportPage } from './reportUi'

const DIMS: { dim: ParticipationDim; label: string }[] = [
  { dim: 'category', label: 'Category' },
  { dim: 'department', label: 'Department' },
  { dim: 'location', label: 'Unit / Location' },
]
const VIEWS = ['Pending', 'Completed'] as const

const asDim = (v: string): ParticipationDim => (DIMS.some((d) => d.dim === v) ? (v as ParticipationDim) : 'category')

/** The employees / enrollments behind a Group-wise or Category-wise cell: completed or pending, with the reminder action. */
export default function TrainingParticipationPage() {
  const { values, set, page, pageSize } = useUrlFilters({ dim: 'category', key: '', view: 'pending', dateFrom: '', dateTo: '' })
  const dim = asDim(values.dim)
  const view: ParticipationView = values.view === 'completed' ? 'completed' : 'pending'
  const dimLabel = DIMS.find((d) => d.dim === dim)!.label
  const query = { dim, key: values.key, view, dateFrom: values.dateFrom, dateTo: values.dateTo, page, pageSize }
  const { data, loading, error, refetch } = useQuery((signal) => participationReport(query, signal), JSON.stringify(query))
  const { has } = useAuth()
  const notify = useNotify()
  const [term, setTerm] = useState('')
  const [confirm, setConfirm] = useState(false)

  const rows = data?.items ?? []
  const total = data?.total ?? 0
  const visible = rows.filter((r) => matches([r.employeeCode, r.employeeName, r.email, r.location, r.department, r.courseName, r.category], term))
  const completed = view === 'completed'
  const keys = data?.keys ?? []

  return (
    <ReportPage>
      <div className="d-flex gap-3 mb-3 flex-wrap">
        {has(P.reportGroup) && (
          <Link to="/reports/group-training" className="text-decoration-none d-inline-flex align-items-center gap-1" style={{ color: 'var(--brand-primary)', fontWeight: 600, fontSize: '0.9rem' }}>
            <ArrowLeft size={16} /> Location-Wise Training
          </Link>
        )}
        {has(P.reportCategory) && (
          <Link to="/reports/category-participation" className="text-decoration-none d-inline-flex align-items-center gap-1" style={{ color: 'var(--brand-primary)', fontWeight: 600, fontSize: '0.9rem' }}>
            <ArrowLeft size={16} /> Category-Wise Participation
          </Link>
        )}
      </div>

      <ListCard className="audit-list">
        <PillToolbar
          query={term}
          onQueryChange={setTerm}
          searchPlaceholder="Search employees..."
          searchLabel="Search employees..."
          filters={VIEWS}
          activeFilter={completed ? 'Completed' : 'Pending'}
          onFilterChange={(v) => set({ view: v.toLowerCase() })}
          filterLabel="Status"
          filterClassName="participation-view-filter"
          extra={
            <div className="audit-toolbar-extra d-flex align-items-center gap-2">
              <PeriodFilter applied={{ dateFrom: values.dateFrom, dateTo: values.dateTo }} onApply={(p) => set(p)} submitLabel="Apply" showReset={false} />
            </div>
          }
          onNew={!completed && total > 0 && has(P.reminderSend) ? () => setConfirm(true) : undefined}
          newIcon={<Bell size={14} />}
          newLabel={`Send Reminders (${data?.pendingEmployees ?? 0})`}
        />
        <div className="report-filters">
          <Segmented
            className="pill-filters"
            aria-label="Group By"
            value={dim}
            options={DIMS.map((d) => ({ value: d.dim, label: d.label }))}
            onChange={(v) => set({ dim: v as ParticipationDim, key: '' })}
          />
          <Select size="small" aria-label={dimLabel} value={values.key} onChange={(v) => set({ key: v })}
            options={[
              { value: '', label: `All ${dimLabel}s` },
              ...(values.key && !keys.includes(values.key) ? [{ value: values.key, label: values.key }] : []),
              ...keys.map((k) => ({ value: k, label: k })),
            ]} />
        </div>

        {loading && !data ? <LoadingBlock /> : error && !data ? <ErrorBlock error={error} onRetry={refetch} /> : (<>
          <div className="participation-table">
            <ContentTable<ParticipationRow>
              rowKey="enrollmentId"
              dataSource={visible}
              locale={{
                emptyText: rows.length > 0
                  ? 'No employees match your search.'
                  : completed ? 'No completed enrollments in this scope yet.' : 'Nothing pending in this scope — everyone is up to date.',
              }}
              pagination={false}
              columns={[
                { title: 'Emp Code', width: 100, dataIndex: 'employeeCode', render: (v?: string | null) => v || '-' },
                {
                  title: 'Employee', width: 180, key: 'employee',
                  render: (_, r) => <>{r.employeeName}<div className="tenant-muted" style={{ fontSize: 12 }}>{r.email || 'no email'}</div></>,
                },
                { title: 'Unit/Location', width: 120, dataIndex: 'location', render: (v?: string | null) => v || '-' },
                { title: 'Department', width: 120, dataIndex: 'department', render: (v?: string | null) => v || '-' },
                { title: 'Course', width: 195, dataIndex: 'courseName', render: (v: string) => <span className="participation-course">{v}</span> },
                { title: 'Category', width: 125, dataIndex: 'category', render: (v?: string | null) => v || 'Uncategorised' },
                { title: 'Status', width: 145, key: 'status', render: (_: unknown, r: ParticipationRow) => <div className="d-flex align-items-center gap-2"><span className="badge-soft badge-soft-gray">{completed ? 'Completed' : r.status}</span>{!completed && <span>{r.progressPct}%</span>}</div> },
                { title: 'Completed On', width: 135, key: 'completedOn', render: (_: unknown, r: ParticipationRow) => <span className="tenant-muted">{completed ? fmtDate(r.completedAt) : '-'}</span> },
                { title: 'Days Pending', width: 110, key: 'daysPending', render: (_: unknown, r: ParticipationRow) => completed ? '-' : r.daysPending ?? '-' },
              ]}
            />
          </div>
          {total > 0 && (
            <Pager
              page={data?.page ?? page}
              pageSize={data?.pageSize ?? pageSize}
              total={total}
              shown={rows.length}
              onPage={(p) => set({ page: String(p) })}
              onPageSize={(s) => set({ pageSize: String(s) })}
            />
          )}
        </>)}
      </ListCard>

      <ConfirmModal
        open={confirm}
        title="Send Reminders"
        okText="Send Reminders"
        onCancel={() => setConfirm(false)}
        onConfirm={async () => {
          try {
            const r = await sendReminders({ dim, ...(values.key ? { key: values.key } : {}), ...(values.dateFrom ? { dateFrom: values.dateFrom } : {}), ...(values.dateTo ? { dateTo: values.dateTo } : {}) })
            notify.success(r.queued ? `Training reminder queued for ${r.queued} enrollment(s).` : 'Nothing to remind — no pending enrollments in this scope.')
            setConfirm(false)
          } catch (e) { notify.error(e) }
        }}
      >
        Send a training reminder to all {data?.pendingEmployees ?? 0} pending employee(s) in this scope?
      </ConfirmModal>
    </ReportPage>
  )
}

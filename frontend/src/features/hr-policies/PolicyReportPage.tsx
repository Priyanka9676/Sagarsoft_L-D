import { useState, type ReactNode } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Input } from 'antd'
import type { TableProps } from 'antd'
import { ArrowLeft, Building2, Eye, History, Hourglass, ListChecks, Search, ShieldCheck } from 'lucide-react'
import {
  departmentReport, employeeStatusReport, exportPolicyReport, pendingReport, policyOptions, versionHistoryReport, viewedReport,
  type DepartmentRow, type EmployeeStatusRow, type PolicyEmployeeRow, type PolicyOption, type PolicyReportKey, type VersionHistoryRow,
} from '../../api/hrPolicies'
import type { Query } from '../../api/client'
import type { Paged } from '../../api/types'
import { ListCard } from '../../components/ui/ListCard'
import { EmptyBlock, ErrorBlock, LoadingBlock } from '../../components/ui/State'
import { TruncatedText } from '../../components/ui/TruncatedText'
import { useQuery } from '../../hooks/useQuery'
import { useUrlFilters } from '../../hooks/useUrlFilters'
import NotFoundPage from '../errors/NotFoundPage'
import { ContentLook } from '../learning-management/content/ContentLook'
import { ContentTable } from '../learning-management/content/ContentTable'
import { countCell, DownloadButton, matches, Pager, ReportPage, SectionHead } from '../reports/reportUi'
import { dash, day, dayTime, ListHead, PolicyStatusBadge } from './policyParts'
import { REPORT_BASE } from './reportRoutes'

interface TableSpec<T> {
  /** the report's name in the address, which the Excel export is asked for by */
  report: PolicyReportKey
  title: string
  /** the header's icon, as the previous LMS's */
  icon: ReactNode
  placeholder: string
  empty: string
  /** what the in-page search reports finding none of */
  noun: string
  rowKey: (row: T) => string | number
  text: (row: T) => (string | number | null | undefined)[]
  columns: NonNullable<TableProps<T>['columns']>
  load: (query: Query, signal: AbortSignal) => Promise<Paged<T>>
}

/** One page of a report with the in-page row search. `query` is null while no policy is chosen yet. */
function ReportTable<T extends object>({ spec, query }: { spec: TableSpec<T>; query: Query | null }) {
  const { set, page, pageSize } = useUrlFilters({ versionId: '', policyId: '' })
  const [term, setTerm] = useState('')
  const full = { ...query, page, pageSize }
  const { data, loading, error, refetch } = useQuery((signal) => spec.load(full, signal), spec.title + JSON.stringify(full), query !== null)
  const rows = (data?.items ?? []).filter((r) => matches(spec.text(r), term))
  // The fixed columns plus 160px for each one that takes the rest; a narrower card scrolls the table sideways.
  const minWidth = spec.columns.reduce((sum, c) => sum + (typeof c.width === 'number' ? c.width : 160), 0)

  return (
    <>
      <ListHead icon={spec.icon} title={spec.title} count={data?.total ?? 0}>
        <Input
          allowClear
          aria-label="Search"
          placeholder={spec.placeholder}
          prefix={<Search size={14} color="var(--shell-text-400)" aria-hidden="true" />}
          style={{ width: 260 }}
          value={term}
          onChange={(e) => setTerm(e.target.value)}
        />
        {/* every row of the report for the policy shown, not just this page; hidden without report.export */}
        {query !== null && <DownloadButton format="xlsx" download={() => exportPolicyReport(spec.report, query)} />}
      </ListHead>
      {error && !data ? <ErrorBlock error={error} onRetry={refetch} /> : (
        <ContentTable<T>
          rowKey={spec.rowKey}
          dataSource={rows}
          loading={loading}
          locale={{ emptyText: <EmptyBlock text={term ? `No ${spec.noun} match your search — try a different term.` : spec.empty} /> }}
          scroll={{ x: minWidth }}
          pagination={false}
          columns={spec.columns}
        />
      )}
      {!!data?.total && (
        <Pager
          page={data.page}
          pageSize={data.pageSize}
          total={data.total}
          shown={rows.length}
          onPage={(p) => set({ page: String(p) })}
          onPageSize={(s) => set({ pageSize: String(s) })}
        />
      )}
    </>
  )
}

/** The Learning Progress Report's usage bar: the figure over a thin bar. */
const Completed = ({ pct }: { pct: number }) => (
  <div className="tenant-usage">
    <span className="tenant-usage-pct">{pct}%</span>
    <div className="tenant-bar"><div className="tenant-bar-fill" style={{ width: `${pct}%` }} /></div>
  </div>
)
const text = (v?: string | null) => <TruncatedText>{v || '-'}</TruncatedText>

// Fixed widths for figures, dates and codes; the name column takes what is left. Headings stay on one line, as in the
// Course Content tables, so each fixed width holds its heading (and its widest value) inside the 20px cell padding.
const employeeColumns: NonNullable<TableProps<PolicyEmployeeRow>['columns']> = [
  { title: 'Employee ID', dataIndex: 'employeeCode', width: 128, render: text },
  { title: 'Employee Name', dataIndex: 'name', render: (v: string) => <TruncatedText>{v}</TruncatedText> },
  { title: 'Location', dataIndex: 'location', width: 110, render: text },
  { title: 'Department', dataIndex: 'department', width: 132, render: text },
]
const employeeText = (r: PolicyEmployeeRow) => [r.employeeCode, r.name, r.location, r.department, r.email]

const viewedSpec: TableSpec<PolicyEmployeeRow> = {
  report: 'viewed', title: 'Viewed Employees', icon: <Eye size={16} />, placeholder: 'Search employees...', empty: 'No one has viewed this policy yet.', noun: 'employees',
  rowKey: (r) => r.userId, text: employeeText, load: viewedReport,
  columns: [
    ...employeeColumns,
    { title: 'Viewed Date', dataIndex: 'viewedAt', width: 168, render: dayTime },
    { title: 'Acknowledged Date', dataIndex: 'acknowledgedAt', width: 190, render: dayTime },
  ],
}
const pendingSpec: TableSpec<PolicyEmployeeRow> = {
  report: 'pending', title: 'Pending Employees', icon: <Hourglass size={16} />, placeholder: 'Search employees...', empty: 'Everyone in scope has acknowledged this policy — nothing pending.', noun: 'employees',
  rowKey: (r) => r.userId, text: employeeText, load: pendingReport,
  columns: [
    ...employeeColumns,
    { title: 'Email', dataIndex: 'email', width: 200, render: text },
    { title: 'Days Pending', dataIndex: 'daysPending', width: 140, className: 'col-center', render: dash },
  ],
}
const departmentSpec: TableSpec<DepartmentRow> = {
  report: 'departments', title: 'Department-Wise Compliance', icon: <Building2 size={16} />, placeholder: 'Search departments...', empty: 'No department compliance data available for this policy yet.', noun: 'departments',
  rowKey: (r) => r.department, text: (r) => [r.department], load: departmentReport,
  columns: [
    { title: 'Department', dataIndex: 'department', render: text },
    { title: 'Total Employees', dataIndex: 'totalEmployees', width: 164, render: countCell },
    { title: 'Viewed', dataIndex: 'viewed', width: 110, render: countCell },
    { title: 'Acknowledged', dataIndex: 'acknowledged', width: 152, render: countCell },
    { title: 'Pending', dataIndex: 'pending', width: 110, render: countCell },
  ],
}
const historySpec: TableSpec<VersionHistoryRow> = {
  report: 'version-history', title: 'Policy Version History', icon: <History size={16} />, placeholder: 'Search versions...', empty: 'No versions match this selection yet.', noun: 'versions',
  rowKey: (r) => r.versionId, text: (r) => [r.policyName, r.versionNumber, r.status, r.uploadedBy], load: versionHistoryReport,
  columns: [
    { title: 'Policy Name', dataIndex: 'policyName', render: (v: string) => <TruncatedText twoLines>{v}</TruncatedText> },
    { title: 'Version', dataIndex: 'versionNumber', width: 100, render: (v: string) => `v${v}` },
    { title: 'Status', dataIndex: 'status', width: 168, render: (_, r) => <PolicyStatusBadge status={r.status} /> },
    { title: 'Uploaded By', dataIndex: 'uploadedBy', width: 140, render: text },
    { title: 'Approval Date', dataIndex: 'approvalDate', width: 148, render: day },
    { title: 'Published Date', dataIndex: 'publishDate', width: 152, render: day },
  ],
}
const statusSpec: TableSpec<EmployeeStatusRow> = {
  report: 'employee-status', title: 'Policy-Wise Employee Status', icon: <ListChecks size={16} />, placeholder: 'Search policies...', empty: 'No published policies yet — status will appear here once a policy is published.', noun: 'policies',
  rowKey: (r) => r.versionId, text: (r) => [r.policyName, r.versionNumber], load: employeeStatusReport,
  columns: [
    { title: 'Policy Name', dataIndex: 'policyName', render: (v: string) => <TruncatedText twoLines>{v}</TruncatedText> },
    { title: 'Version', dataIndex: 'versionNumber', width: 100, render: (v: string) => `v${v}` },
    { title: 'Total Employees', dataIndex: 'totalEmployees', width: 164, render: countCell },
    { title: 'Viewed', dataIndex: 'viewedCount', width: 96, render: countCell },
    { title: 'Acknowledged', dataIndex: 'acknowledgedCount', width: 152, render: countCell },
    { title: 'Pending', dataIndex: 'pendingCount', width: 100, render: countCell },
    { title: '% Completed', dataIndex: 'pctCompleted', width: 140, className: 'col-center', render: (v: number) => <Completed pct={v} /> },
    {
      // the previous LMS's three worded buttons, side by side
      title: 'Actions', key: 'actions', width: 252, render: (_, r) => (
        <div className="d-inline-flex gap-1">
          <Link className="policy-row-link" to={`${REPORT_BASE}/viewed?versionId=${r.versionId}`} aria-label={`Viewed employees of ${r.policyName}`}>Viewed</Link>
          <Link className="policy-row-link" to={`${REPORT_BASE}/pending?versionId=${r.versionId}`} aria-label={`Pending employees of ${r.policyName}`}>Pending</Link>
          <Link className="policy-row-link" to={`${REPORT_BASE}/departments?versionId=${r.versionId}`} aria-label={`Department compliance of ${r.policyName}`}>By Dept</Link>
        </div>
      ),
    },
  ],
}

/** The "Policies" panel beside a report: its own search and one choice. */
function PolicyPanel({ options, selected, allLabel, onSelect, withVersion }: {
  options: PolicyOption[]; selected: string; allLabel?: string; onSelect: (value: string) => void; withVersion: boolean
}) {
  const [term, setTerm] = useState('')
  const item = (value: string, label: ReactNode) => (
    <button key={value} type="button" className={`course-filter-item ${value === selected ? 'active' : ''}`} aria-pressed={value === selected} onClick={() => onSelect(value)}>
      <span className="course-filter-radio" />
      <span>{label}</span>
    </button>
  )
  return (
    <div className="feedback-rail">
      <SectionHead icon={<ShieldCheck size={15} />} title="Policies" />
      <div className="px-3 pt-2">
        <Input allowClear size="small" aria-label="Search Policies" placeholder="Search policies..." value={term} onChange={(e) => setTerm(e.target.value)} />
      </div>
      <div className="side-filter-scroll">
        {allLabel && item('', allLabel)}
        {options.filter((o) => matches([o.policyName], term)).map((o) =>
          item(String(withVersion ? o.versionId : o.policyId), withVersion ? `${o.policyName} (v${o.versionNumber})` : o.policyName))}
        {options.length === 0 && <p className="feedback-empty">No published policies yet.</p>}
      </div>
    </div>
  )
}

/** A report about one chosen published version (the first one unless the address names another). */
function VersionReport({ spec }: { spec: TableSpec<PolicyEmployeeRow> | TableSpec<DepartmentRow> }) {
  const { values, set } = useUrlFilters({ versionId: '', policyId: '' })
  const options = useQuery((signal) => policyOptions(false, signal), 'policy-options')
  if (options.error && !options.data) return <ErrorBlock error={options.error} onRetry={options.refetch} />
  if (!options.data) return <LoadingBlock />
  const selected = values.versionId || String(options.data[0]?.versionId ?? '')
  return (
    <div className="feedback-split">
      <PolicyPanel options={options.data} selected={selected} withVersion onSelect={(versionId) => set({ versionId })} />
      <div className="feedback-main">
        {selected ? (
          <ReportTable key={selected} spec={spec as TableSpec<object>} query={{ versionId: selected }} />
        ) : (
          <p className="feedback-empty">{spec.empty}</p>
        )}
      </div>
    </div>
  )
}

function HistoryReport() {
  const { values, set } = useUrlFilters({ versionId: '', policyId: '' })
  const options = useQuery((signal) => policyOptions(true, signal), 'policy-options-all')
  return (
    <div className="feedback-split">
      <PolicyPanel options={options.data ?? []} selected={values.policyId} allLabel="All Policies" withVersion={false} onSelect={(policyId) => set({ policyId })} />
      <div className="feedback-main">
        <ReportTable key={values.policyId} spec={historySpec} query={{ policyId: values.policyId }} />
      </div>
    </div>
  )
}

export default function PolicyReportPage() {
  const { report } = useParams()
  const body =
    report === 'employee-status' ? <ReportTable spec={statusSpec} query={{}} />
      : report === 'viewed' ? <VersionReport key={report} spec={viewedSpec} />
        : report === 'pending' ? <VersionReport key={report} spec={pendingSpec} />
          : report === 'departments' ? <VersionReport key={report} spec={departmentSpec} />
            : report === 'version-history' ? <HistoryReport />
              : null
  if (!body) return <NotFoundPage />
  return (
    <ContentLook>
      <ReportPage>
        <div className="policy-page">
          <Link to={REPORT_BASE} className="policy-back"><ArrowLeft size={14} aria-hidden="true" /> Back to Policy Dashboard</Link>
          {/* the Course Content tables' look: headings on one line, 20px cell padding (no policy-table / wrap-heads) */}
          <ListCard className="audit-list feedback-card">{body}</ListCard>
        </div>
      </ReportPage>
    </ContentLook>
  )
}

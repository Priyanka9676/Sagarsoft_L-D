import { useState, type ReactNode } from 'react'
import { Button, Select } from 'antd'
import { Award, CalendarCheck, CalendarDays, Check, ChevronRight, ClipboardList, Funnel, Gauge, Percent, TriangleAlert, Users, X } from 'lucide-react'
import { completionFilterOptions, completionReport } from '../../api/reports'
import type { CompletionFilterOptions, CompletionRow } from '../../api/types'
import { Badge } from '../../components/ui/Badge'
import { BrandModal } from '../../components/ui/BrandModal'
import { DateRangeFilter } from '../../components/ui/DateRangeFilter'
import { ListCard } from '../../components/ui/ListCard'
import { TruncatedText } from '../../components/ui/TruncatedText'
import { ErrorBlock, LoadingBlock } from '../../components/ui/State'
import { PillToolbar } from '../../components/ui/Toolbar'
import { CertificateModal } from '../self-service/CertificateModal'
import { useQuery } from '../../hooks/useQuery'
import { useUrlFilters } from '../../hooks/useUrlFilters'
import { ContentTable } from '../learning-management/content/ContentTable'
import { ExportButton, fmtDate, Pager, ProgressBar, ReportPage, StatTiles, useDraft } from './reportUi'
import { ScoreReportView } from './ScoreReportView'

const NO_OPTIONS: CompletionFilterOptions = { locations: [], departments: [], courses: [], batches: [] }

const same = (a?: string | null, b?: string | null) => (a ?? '').trim().toLowerCase() === (b ?? '').trim().toLowerCase()

type Preview = { kind: 'certificate'; row: CompletionRow } | { kind: 'score'; row: CompletionRow }

/** Long dropdown values: the same tooltip when the chosen value or a list row ends in "…". */
const longText = {
  labelRender: ({ label }: { label?: ReactNode }) => <TruncatedText>{label}</TruncatedText>,
  optionRender: ({ label }: { label?: ReactNode }) => <TruncatedText>{label}</TruncatedText>,
}

/** The platform tables' dot pill. */
function StatusPill({ row }: { row: CompletionRow }) {
  const tone = row.status === 'completed' ? 'green' : row.attemptCount ? 'red' : row.status === 'in_progress' ? 'amber' : 'slate'
  return <span className={`tenant-status is-${tone}`}><span className="dot" />{row.statusLabel}</span>
}

/** One row of the platform's fact list (its course panels); a missing value reads as plain words, not a dash. */
function PaneFact({ icon, label, value, empty }: { icon: ReactNode; label: string; value?: string | null; empty: string }) {
  return (
    <li>
      <span className="crd-fact-icon" aria-hidden="true">{icon}</span>
      <span className="crd-fact-label">{label}</span>
      <span className={`crd-fact-value${value ? '' : ' is-empty'}`}>{value || empty}</span>
    </li>
  )
}

export default function CompletionReportPage() {
  const { values, set, page, pageSize } = useUrlFilters({ dateFrom: '', dateTo: '', q: '', location: '', department: '', status: '', courseId: '', batchId: '' })
  const filters = { ...values }
  const query = { ...filters, page, pageSize }
  const { data, loading, error, refetch } = useQuery((signal) => completionReport(query, signal), JSON.stringify(query))
  const options = useQuery(completionFilterOptions, 'completion-filter-options').data ?? NO_OPTIONS
  const [draft, setDraft] = useDraft({ q: values.q, location: values.location, department: values.department, status: values.status, courseId: values.courseId, batchId: values.batchId, dateFrom: values.dateFrom, dateTo: values.dateTo })
  const [preview, setPreview] = useState<Preview | null>(null)
  const [detailsId, setDetailsId] = useState<number | null>(null)

  // Location -> Department and Course, Course -> Batch (as the source report); a choice that is no longer offered is cleared.
  const departmentsFor = (location: string) => [...new Set(options.departments.filter((d) => !location || same(d.location, location)).map((d) => d.department))].sort()
  const coursesFor = (location: string) => {
    if (!location) return options.courses
    const inLocation = options.courses.filter((c) => c.locations.some((l) => same(l, location)))
    return inLocation.length ? inLocation : options.courses // no course belongs to the location: offer all, not an empty list
  }
  const batchesFor = (courseId: string) => options.batches.filter((b) => !courseId || String(b.courseId) === courseId)

  const departments = departmentsFor(draft.location)
  const courses = coursesFor(draft.location)
  const batches = batchesFor(draft.courseId)

  const onLocation = (location: string) => {
    const next = { ...draft, location }
    if (next.department && !departmentsFor(location).includes(next.department)) next.department = ''
    if (next.courseId && !coursesFor(location).some((c) => String(c.id) === next.courseId)) next.courseId = ''
    if (next.batchId && !batchesFor(next.courseId).some((b) => b.batchId === next.batchId)) next.batchId = ''
    setDraft(next)
  }
  const onCourse = (courseId: string) => {
    const next = { ...draft, courseId }
    if (next.batchId && !batchesFor(courseId).some((b) => b.batchId === next.batchId)) next.batchId = ''
    setDraft(next)
  }

  const summary = data?.summary
  const rows = data?.items ?? []
  const total = data?.total ?? 0
  // Read from the current rows, so the details stay fresh and close when the row leaves the page.
  const details = rows.find((r) => r.enrollmentId === detailsId) ?? null
  const anyFilter = Boolean(values.q || values.location || values.department || values.status || values.courseId || values.batchId)

  return (
    <ReportPage>
      <StatTiles
        tiles={[
          { label: 'Total Enrollments', value: summary?.total ?? 0, hint: 'All enrolled employees', icon: <Users size={20} />, tone: 'purple' },
          { label: 'Completed', value: summary?.completed ?? 0, hint: 'Finished the course', icon: <Check size={20} />, tone: 'green' },
          { label: 'Completion Rate', value: `${summary?.completionRate ?? 0}%`, hint: 'Of all enrollments', icon: <Percent size={20} />, tone: 'blue' },
          { label: 'Certificates Issued', value: summary?.certificatesIssued ?? 0, hint: 'Earned so far', icon: <Award size={20} />, tone: 'amber' },
          { label: 'Overdue', value: summary?.overdue ?? 0, hint: 'Past the due date', icon: <TriangleAlert size={20} />, tone: 'red' },
        ]}
      />

      <ListCard className="audit-list wrap-heads">
        <h6 className="visually-hidden">Detailed Enrollment Report</h6>
        <form onSubmit={(e) => { e.preventDefault(); set(draft) }}>
          <PillToolbar
            query={draft.q}
            onQueryChange={(q) => setDraft({ ...draft, q })}
            searchPlaceholder="Employee Name"
            searchLabel="Employee Name"
            extra={
              <div className="audit-toolbar-extra d-flex align-items-center gap-2">
                <DateRangeFilter dateFrom={draft.dateFrom} dateTo={draft.dateTo} onChange={(range) => setDraft({ ...draft, ...range })} />
                <ExportButton report="completion" format="xlsx" filters={filters} />
              </div>
            }
          />
          <div className="report-filters">
            <Select size="small" {...longText} aria-label="Location" value={draft.location} onChange={onLocation}
              options={[{ value: '', label: 'All Locations' }, ...options.locations.map((l) => ({ value: l, label: l }))]} />
            <Select size="small" {...longText} aria-label="Department" value={draft.department} onChange={(v) => setDraft({ ...draft, department: v })}
              options={[{ value: '', label: 'All Departments' }, ...departments.map((d) => ({ value: d, label: d }))]} />
            <Select size="small" aria-label="Status" value={draft.status} onChange={(v) => setDraft({ ...draft, status: v })}
              options={[{ value: '', label: 'All Statuses' }, { value: 'enrolled', label: 'Enrolled' }, { value: 'in_progress', label: 'In Progress' }, { value: 'completed', label: 'Completed' }]} />
            <Select size="small" {...longText} aria-label="Course" value={draft.courseId} onChange={onCourse}
              options={[{ value: '', label: 'All Courses' }, ...courses.map((c) => ({ value: String(c.id), label: c.name }))]} />
            <Select size="small" {...longText} aria-label="Batch" value={draft.batchId} onChange={(v) => setDraft({ ...draft, batchId: v })}
              options={[{ value: '', label: 'All Batches' }, ...batches.map((b) => ({ value: b.batchId, label: b.name }))]} />
            <div className="ms-auto d-flex gap-2">
              <Button
                // clears what was typed and not yet applied too: the draft only follows the URL when the URL changes, and with
                // nothing applied yet it does not
                onClick={() => {
                  setDraft({ q: '', location: '', department: '', status: '', courseId: '', batchId: '', dateFrom: '', dateTo: '' })
                  set({ q: '', location: '', department: '', status: '', courseId: '', batchId: '', dateFrom: '', dateTo: '' })
                }}
              >
                Reset
              </Button>
              <Button type="primary" htmlType="submit" icon={<Funnel size={14} />}>Filter</Button>
            </div>
          </div>
        </form>

        {loading && !data ? <LoadingBlock /> : error && !data ? <ErrorBlock error={error} onRetry={refetch} /> : (<>
          {/* Inside the card: the table makes room and the selected row's details sit on its right. */}
          <div className={`report-split progress-cols${details ? ' has-details' : ''}`}>
            <div className="report-split-table">
              <ContentTable<CompletionRow>
                rowKey="enrollmentId"
                dataSource={rows}
                locale={{ emptyText: anyFilter ? 'No enrollments match these filters — try adjusting your search or clearing a filter.' : 'No enrollments yet.' }}
                pagination={false}
                // The fixed columns below plus ~120px each for Employee and Course: fits a 1600px screen without scrolling.
                scroll={{ x: details ? 1150 : 1240 }}
                rowClassName={(r) => `report-row${r.enrollmentId === details?.enrollmentId ? ' is-selected' : ''}`}
                onRow={(r) => {
                  const selected = r.enrollmentId === details?.enrollmentId
                  const toggle = () => setDetailsId(selected ? null : r.enrollmentId)
                  return {
                    onClick: toggle,
                    onKeyDown: (e) => {
                      if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); toggle() }
                    },
                    tabIndex: 0,
                    'aria-expanded': selected,
                    'aria-label': `${r.employeeName}, ${selected ? 'hide' : 'show'} details`,
                  } as React.HTMLAttributes<HTMLElement>
                }}
                // Columns whose content has a set size (pills, tags, figures, the arrow) get exactly that, so a status such
                // as "Failed (3 attempts)" stays on one line; Employee and Course share what is left and grow with the screen.
                columns={[
                  {
                    title: 'Employee', key: 'employee',
                    render: (_, r) => (
                      <>
                        <TruncatedText>{r.employeeName}</TruncatedText>
                        <TruncatedText className="tenant-muted">{r.email}</TruncatedText>
                      </>
                    ),
                  },
                  // The values the dropdowns above filter on.
                  { title: 'Location', width: 112, dataIndex: 'location', render: (v?: string | null) => <TruncatedText>{v || '-'}</TruncatedText> },
                  { title: 'Department', width: 120, dataIndex: 'department', render: (v?: string | null) => <TruncatedText>{v || '-'}</TruncatedText> },
                  { title: 'Course', dataIndex: 'courseName', render: (v: string) => <TruncatedText twoLines>{v}</TruncatedText> },
                  { title: 'Batch', width: 120, dataIndex: 'batchName', render: (v?: string | null) => <TruncatedText twoLines>{v || '-'}</TruncatedText> },
                  {
                    title: 'Category', className: 'col-center', width: 168, key: 'category',
                    render: (_, r) => (r.category ? <Badge tone="purple">{r.category}</Badge> : '-'),
                  },
                  {
                    title: 'Status', className: 'col-center', width: 172, key: 'status',
                    render: (_, r) => <StatusPill row={r} />,
                  },
                  {
                    title: 'Progress', className: 'col-center', width: 124, dataIndex: 'progressPct',
                    render: (v: number) => <ProgressBar pct={v} />,
                  },
                  ...(details ? [] : [
                    {
                      title: 'Quiz Score', className: 'col-center', width: 110, dataIndex: 'score',
                      // A real score reads as a figure; only the missing one is quiet.
                      render: (v?: number | null) => (v != null ? <span className="report-score">{v}%</span> : <span className="tenant-muted">-</span>),
                    },
                  ]),
                  // Not a button: the whole row opens. The arrow only shows that it can.
                  { title: 'Details', className: 'col-center', width: 90, key: 'open', render: () => <ChevronRight size={18} className="report-row-arrow" aria-hidden="true" /> },
                ]}
              />
            </div>
            {details && (
              <aside className="report-pane" aria-label={`Details of ${details.employeeName}`} key={details.enrollmentId}>
                {/* Only what the table does not show: every other value stays in the selected row. */}
                <div className="report-pane-head">
                  <TruncatedText className="report-pane-title">
                    <strong>{details.employeeName}</strong> <span>Details</span>
                  </TruncatedText>
                  <button type="button" className="report-pane-close" aria-label="Close Details" onClick={() => setDetailsId(null)}><X size={16} aria-hidden="true" /></button>
                </div>
                <ul className="crd-facts report-pane-facts">
                  <PaneFact icon={<CalendarDays size={15} />} label="Enrolled" value={details.enrolledAt && fmtDate(details.enrolledAt)} empty="Not set" />
                  <PaneFact icon={<CalendarCheck size={15} />} label="Completed" value={details.completedAt && fmtDate(details.completedAt)} empty="Not yet" />
                  <PaneFact icon={<Gauge size={15} />} label="Quiz Score" value={details.score != null ? `${details.score}%` : null} empty={details.attemptCount ? 'No score' : 'Not attempted'} />
                </ul>
                {/* A button only for what this enrollment actually has; nothing to do means no empty rows. */}
                {(details.certificateId || details.hasScoreReport) && (
                  <div className="report-pane-foot">
                    {details.certificateId && <Button icon={<Award size={14} />} onClick={() => setPreview({ kind: 'certificate', row: details })}>Preview Certificate</Button>}
                    {details.hasScoreReport && <Button icon={<ClipboardList size={14} />} onClick={() => setPreview({ kind: 'score', row: details })}>View Score</Button>}
                  </div>
                )}
              </aside>
            )}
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

      <CertificateModal
        certificateId={preview?.kind === 'certificate' ? preview.row.certificateId ?? null : null}
        title={preview?.row.courseName}
        onClose={() => setPreview(null)}
      />

      <BrandModal
        open={preview?.kind === 'score'}
        onCancel={() => setPreview(null)}
        footer={<Button onClick={() => setPreview(null)}>Close</Button>}
        destroyOnHidden
        title={preview?.row.courseName ?? 'Score Report'}
        subtitle="Score report"
        icon={<ClipboardList size={20} />}
      >
        {preview?.kind === 'score' && <ScoreReportView enrollmentId={preview.row.enrollmentId} />}
      </BrandModal>

    </ReportPage>
  )
}

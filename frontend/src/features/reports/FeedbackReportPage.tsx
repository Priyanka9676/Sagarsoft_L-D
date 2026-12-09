import { useState, type ReactNode } from 'react'
import { BookText, ChartColumn, CircleCheck, Gauge, GraduationCap, Info, ListChecks, MessageSquare, MessageSquareQuote, Percent, Presentation, Star } from 'lucide-react'
import { feedbackReport } from '../../api/reports'
import { Badge } from '../../components/ui/Badge'
import { DateRangeFilter } from '../../components/ui/DateRangeFilter'
import { ListCard } from '../../components/ui/ListCard'
import { ErrorBlock, LoadingBlock } from '../../components/ui/State'
import { PillToolbar } from '../../components/ui/Toolbar'
import { TruncatedText } from '../../components/ui/TruncatedText'
import { useQuery } from '../../hooks/useQuery'
import { useUrlFilters } from '../../hooks/useUrlFilters'
import { ContentTable } from '../learning-management/content/ContentTable'
import { ExportButton, fmtDate, ReportCount, ReportPage, SectionCard, SectionHead, StatTiles } from './reportUi'

/** a score to at most two decimals (the API can send 4.3999999...) */
const show = (v: number | null | undefined) => (v === null || v === undefined ? '-' : Math.round(v * 100) / 100)
const pct = (n: number, of: number) => (of ? Math.floor((n / of) * 100) : 0)
/** How an answer on the 1-5 scale reads: the agreeing ones green, the middle amber, the disagreeing ones red. */
const scaleTone = (value: number) => (value >= 4 ? 'green' : value === 3 ? 'amber' : 'red')

/** One row of the Summary card, in the fact-list look of the Learning Progress details pane. */
function SummaryFact({ icon, label, value }: { icon: ReactNode; label: string; value: ReactNode }) {
  return (
    <li>
      <span className="crd-fact-icon" aria-hidden="true">{icon}</span>
      <span className="crd-fact-label">{label}</span>
      <span className="crd-fact-value">{value}</span>
    </li>
  )
}

/** Training Feedback: ratings and comments of ONE course at a time, picked from the courses that have feedback. */
export default function FeedbackReportPage() {
  const { values, set } = useUrlFilters({ courseId: '', dateFrom: '', dateTo: '' })
  const { data, loading, error, refetch } = useQuery((signal) => feedbackReport(values, signal), JSON.stringify(values))
  const [term, setTerm] = useState('')

  if (loading && !data) return <LoadingBlock />
  if (error && !data) return <ErrorBlock error={error} onRetry={refetch} />
  if (!data) return null

  const visibleCourses = data.courses.filter((c) => c.name.toLowerCase().includes(term.trim().toLowerCase()))
  const noResponses = data.responseCount === 0

  return (
    <ReportPage>
      {!noResponses && (
        <StatTiles
          tiles={[
            { label: 'Responses', value: data.responseCount, hint: 'Feedback received', icon: <MessageSquare size={20} />, tone: 'purple' },
            { label: 'Response Rate', value: `${data.responseRate}%`, hint: 'Of completed', icon: <Percent size={20} />, tone: 'blue' },
            { label: 'Overall Rating /5', value: show(data.overallAvg), hint: 'Average rating', icon: <Star size={20} />, tone: 'green' },
            { label: 'Trainer Score /5', value: show(data.trainerAvg), hint: 'Average score', icon: <Presentation size={20} />, tone: 'amber' },
            { label: 'Content Score /5', value: show(data.contentAvg), hint: 'Average score', icon: <BookText size={20} />, tone: 'slate' },
          ]}
        />
      )}

      <ListCard className="audit-list wrap-heads report-rows feedback-card mb-3">
        <PillToolbar
          query={term}
          onQueryChange={setTerm}
          searchPlaceholder="Search courses..."
          searchLabel="Search Courses"
          extra={
            <div className="audit-toolbar-extra d-flex align-items-center gap-2">
              <DateRangeFilter dateFrom={values.dateFrom} dateTo={values.dateTo} onChange={set} />
              {!noResponses && <ExportButton report="feedback" format="xlsx" filters={{ courseId: data.courseId, dateFrom: values.dateFrom, dateTo: values.dateTo }} />}
            </div>
          }
        />

        <div className="feedback-split">
          <div className="feedback-rail">
            <SectionHead icon={<GraduationCap size={15} />} title="Courses" />
            <div className="side-filter-scroll">
              {data.courses.length === 0 && <p className="feedback-empty">No feedback has been submitted yet.</p>}
              {visibleCourses.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className={`course-filter-item ${c.id === data.courseId ? 'active' : ''}`}
                  aria-pressed={c.id === data.courseId}
                  onClick={() => set({ courseId: String(c.id) })}
                >
                  <span className="course-filter-radio" />
                  <span>{c.name} <span className="course-filter-count">({c.responses})</span></span>
                </button>
              ))}
            </div>
          </div>

          <div className="feedback-main">
            {noResponses ? (
              <p className="feedback-empty">No feedback responses for this course yet.</p>
            ) : (
              <>
                <SectionHead icon={<ListChecks size={15} />} title={`Statement Ratings — ${data.courseName}`} />
                <ContentTable
                  rowKey="key"
                  dataSource={data.statements}
                  pagination={false}
                  scroll={{ x: 860 }}
                  columns={[
                    { title: 'Statement', dataIndex: 'text' },
                    ...data.scale.map((sc) => ({
                      title: sc.label, width: '10%', className: 'col-center', key: String(sc.value),
                      render: (_: unknown, s: (typeof data.statements)[number]) => {
                        const n = s.dist[String(sc.value)]
                        return n ? <ReportCount value={n} tone={scaleTone(sc.value)} /> : <span className="tenant-muted">-</span>
                      },
                    })),
                    { title: 'Avg', width: '7%', className: 'col-center', dataIndex: 'avg', render: (v: number | null | undefined) => <strong>{show(v)}</strong> },
                    {
                      title: 'Score', width: '14%', className: 'col-center', key: 'score',
                      render: (_, s) => (
                        <div className="tenant-usage mx-auto">
                          <div className="tenant-bar"><div className="tenant-bar-fill" style={{ width: `${Math.floor(((s.avg ?? 0) / 5) * 100)}%` }} /></div>
                        </div>
                      ),
                    },
                  ]}
                />
              </>
            )}
          </div>
        </div>
      </ListCard>

      {!noResponses && (
        <>
          <div className="row g-3 mb-3">
            <div className="col-md-6">
              <SectionCard icon={<ChartColumn size={15} />} title="Overall Rating" className="feedback-facts-card h-100">
                <ul className="crd-facts feedback-facts feedback-ratings">
                  {data.overallRatings.map((o) => {
                    const n = data.overallDist[o.code] ?? 0
                    return (
                      <li key={o.code}>
                        <span className="crd-fact-label">{o.label}</span>
                        <span className="feedback-bar"><span style={{ width: `${pct(n, data.responseCount)}%` }} /></span>
                        <span className="crd-fact-value">{n}</span>
                      </li>
                    )
                  })}
                </ul>
              </SectionCard>
            </div>
            <div className="col-md-6">
              <SectionCard icon={<Info size={15} />} title="Summary" className="feedback-facts-card h-100">
                <ul className="crd-facts feedback-facts">
                  <SummaryFact icon={<MessageSquare size={15} />} label="Responses" value={data.responseCount} />
                  <SummaryFact icon={<CircleCheck size={15} />} label="Completed Enrollments" value={data.completedCount} />
                  <SummaryFact icon={<Percent size={15} />} label="Response Rate" value={`${data.responseRate}%`} />
                  <SummaryFact icon={<Gauge size={15} />} label="All-statement average" value={`${show(data.combinedAvg)} / 5`} />
                  <SummaryFact icon={<Presentation size={15} />} label="Trainer Score" value={`${show(data.trainerAvg)} / 5`} />
                  <SummaryFact icon={<BookText size={15} />} label="Content Score" value={`${show(data.contentAvg)} / 5`} />
                </ul>
              </SectionCard>
            </div>
          </div>

          <SectionCard icon={<MessageSquareQuote size={15} />} title="Improvement Comments" count={data.comments.length} className="wrap-heads report-rows">
            {data.comments.length > 0 ? (
              <ContentTable
                rowKey={(_, i) => String(i)}
                dataSource={data.comments}
                pagination={false}
                scroll={{ x: 860 }}
                columns={[
                  { title: 'Employee', width: '16%', dataIndex: 'employeeName', render: (v: string) => <TruncatedText>{v}</TruncatedText> },
                  { title: 'Location', width: '11%', dataIndex: 'location', render: (v?: string | null) => <TruncatedText>{v || '-'}</TruncatedText> },
                  { title: 'Department', width: '12%', dataIndex: 'department', render: (v?: string | null) => <TruncatedText>{v || '-'}</TruncatedText> },
                  { title: 'Overall', width: '11%', className: 'col-center', dataIndex: 'overallRating', render: (v?: string | null) => (v ? <Badge tone="purple">{v}</Badge> : '-') },
                  { title: 'Submitted', width: '12%', dataIndex: 'submittedAt', render: (v?: string | null) => <span className="tenant-muted">{fmtDate(v)}</span> },
                  { title: 'What can be improved', dataIndex: 'text' },
                ]}
              />
            ) : (
              <p className="feedback-empty">No written improvement suggestions were submitted for this course.</p>
            )}
          </SectionCard>
        </>
      )}
    </ReportPage>
  )
}

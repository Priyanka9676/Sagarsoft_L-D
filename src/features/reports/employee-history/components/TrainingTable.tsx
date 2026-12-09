import { Award, ClipboardList } from 'lucide-react'
import type { EmployeeTraining } from '../../../../api/types'
import { Badge } from '../../../../components/ui/Badge'
import { IconButton } from '../../../../components/ui/IconButton'
import { TruncatedText } from '../../../../components/ui/TruncatedText'
import { ContentTable } from '../../../learning-management/content/ContentTable'
import { fmtDate, ProgressBar } from '../../reportUi'
import { hoursText, scoreText, trainingTone } from '../mappers'
import type { TrainingPreview } from '../types'

/** Completed on, or when it is due; past due and not completed reads red with "Overdue" under it. */
function DoneOrDue({ t }: { t: EmployeeTraining }) {
  if (t.completedAt) return <span className="text-nowrap">{fmtDate(t.completedAt)}</span>
  if (!t.dueDate) return <span className="tenant-muted">-</span>
  return (
    <div className={t.isOverdue ? 'erd-due is-overdue' : 'erd-due'}>
      <span className="text-nowrap">Due {fmtDate(t.dueDate)}</span>
      {t.isOverdue && <span className="erd-due-flag">Overdue</span>}
    </div>
  )
}

/** Every training of the employee, newest first, with its outcome; the actions open its certificate and score report. */
export function TrainingTable({ rows, emptyText, onPreview, scoreReports = true }: {
  rows: EmployeeTraining[]
  emptyText: string
  onPreview: (p: NonNullable<TrainingPreview>) => void
  /** false on the employee's own page: the score report shows every correct answer, and attempts are not limited */
  scoreReports?: boolean
}) {
  const scoreOf = (t: EmployeeTraining) => scoreReports && t.hasScoreReport
  // An Actions column of dashes only takes room: it is there when some row has something to open.
  const anyAction = rows.some((t) => t.certificateId != null || scoreOf(t))
  return (
    <ContentTable<EmployeeTraining>
      rowKey="enrollmentId"
      dataSource={rows}
      pagination={false}
      scroll={{ x: anyAction ? 1180 : 1080 }}
      locale={{ emptyText }}
      columns={[
        {
          title: 'Course', key: 'course',
          render: (_, t) => (
            <div className="erd-course">
              <TruncatedText className="erd-course-name">{t.courseName}</TruncatedText>
              <TruncatedText className="tenant-muted">
                {[t.courseCode, t.batchName, t.trainingHours != null ? hoursText(t.trainingHours) : null].filter(Boolean).join(' · ') || '-'}
              </TruncatedText>
            </div>
          ),
        },
        { title: 'Category', className: 'col-center', width: 170, dataIndex: 'category', render: (v?: string | null) => (v ? <Badge tone="purple">{v}</Badge> : '-') },
        { title: 'Enrolled', width: 124, dataIndex: 'enrolledAt', render: (v?: string | null) => <span className="text-nowrap">{fmtDate(v)}</span> },
        { title: 'Completed / Due', width: 150, key: 'done', render: (_, t) => <DoneOrDue t={t} /> },
        {
          title: 'Status', className: 'col-center', width: 170, key: 'status',
          render: (_, t) => <span className={`tenant-status text-nowrap is-${trainingTone(t)}`}><span className="dot" />{t.statusLabel}</span>,
        },
        { title: 'Progress', className: 'col-center', width: 120, dataIndex: 'progressPct', render: (v: number) => <ProgressBar pct={v} /> },
        {
          title: 'Score', className: 'col-center', width: 84, dataIndex: 'score',
          render: (v?: number | null) => (scoreText(v) ? <span className="report-score">{scoreText(v)}</span> : <span className="tenant-muted">-</span>),
        },
        {
          title: 'Certificate', width: 170, key: 'certificate',
          render: (_, t) => (t.certificateNumber ? (
            <>
              <TruncatedText>{t.certificateNumber}</TruncatedText>
              {t.certificateValidUntil && (
                <span className={`small text-nowrap ${t.certificateExpired ? 'text-danger' : 'tenant-muted'}`}>
                  {t.certificateExpired ? 'Expired' : 'Valid until'} {fmtDate(t.certificateValidUntil)}
                </span>
              )}
            </>
          ) : <span className="tenant-muted">-</span>),
        },
        ...(anyAction ? [{
          title: 'Actions', className: 'col-center', width: 100, key: 'actions',
          render: (_: unknown, t: EmployeeTraining) => (
            <div className="d-inline-flex gap-1">
              {t.certificateId != null && (
                <IconButton tone="amber" icon={<Award size={15} />} title="Preview Certificate" ariaLabel={`Preview the certificate of ${t.courseName}`}
                  onClick={() => onPreview({ kind: 'certificate', training: t })} />
              )}
              {scoreOf(t) && (
                <IconButton tone="blue" icon={<ClipboardList size={15} />} title="View Score" ariaLabel={`View the score report of ${t.courseName}`}
                  onClick={() => onPreview({ kind: 'score', training: t })} />
              )}
            </div>
          ),
        }] : []),
      ]}
    />
  )
}

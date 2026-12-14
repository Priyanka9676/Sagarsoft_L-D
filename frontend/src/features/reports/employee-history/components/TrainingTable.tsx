import { Tooltip } from 'antd'
import { Award, BookOpen, Check, ClipboardList, Play } from 'lucide-react'
import { Link } from 'react-router-dom'
import type { EmployeeTraining } from '../../../../api/types'
import { IconButton } from '../../../../components/ui/IconButton'
import { TruncatedText } from '../../../../components/ui/TruncatedText'
import { ContentTable } from '../../../learning-management/content/ContentTable'
import { coursePath } from '../../../self-service/learningTabs'
import { fmtDate } from '../../reportUi'
import { hoursText, scoreText, statusText, trainingTone } from '../mappers'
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

/** How far a training got: a bar with its figure, green once it is all done. */
function Progress({ pct }: { pct: number }) {
  return (
    <div className={`erd-progress${pct >= 100 ? ' is-done' : ''}`}>
      <div className="erd-progress-track" aria-hidden="true"><span style={{ width: `${Math.min(pct, 100)}%` }} /></div>
      <span className="erd-progress-pct">{pct}%</span>
    </div>
  )
}

/** Every training of the employee, newest first, with its outcome; the actions continue the course or open its certificate and score report. */
export function TrainingTable({ rows, emptyText, onPreview, scoreReports = true, canContinue = false }: {
  rows: EmployeeTraining[]
  emptyText: string
  onPreview: (p: NonNullable<TrainingPreview>) => void
  /** false on the employee's own page: the score report shows every correct answer, and attempts are not limited */
  scoreReports?: boolean
  /** true only when the record is the signed-in user's own: nobody can take a course for someone else */
  canContinue?: boolean
}) {
  const scoreOf = (t: EmployeeTraining) => scoreReports && t.hasScoreReport
  const continueOf = (t: EmployeeTraining) => canContinue && t.status === 'in_progress'
  // An Actions column of dashes only takes room: it is there when some row has something to open.
  const anyAction = rows.some((t) => t.certificateId != null || scoreOf(t) || continueOf(t))
  return (
    <ContentTable<EmployeeTraining>
      rowKey="enrollmentId"
      dataSource={rows}
      pagination={false}
      scroll={{ x: anyAction ? 1100 : 1020 }}
      locale={{ emptyText }}
      columns={[
        {
          title: 'Course', key: 'course', width: 300,
          render: (_, t) => (
            <div className="erd-course-cell">
              <span className={`erd-course-icon${t.status === 'completed' ? ' is-done' : ''}`} aria-hidden="true">
                {t.status === 'completed' ? <Check size={16} /> : <BookOpen size={16} />}
              </span>
              <div className="erd-course">
                <TruncatedText className="erd-course-name">{t.courseName}</TruncatedText>
                <TruncatedText className="tenant-muted">
                  {[t.category, t.courseCode, t.batchName, t.trainingHours != null ? hoursText(t.trainingHours) : null].filter(Boolean).join(' · ') || '-'}
                </TruncatedText>
              </div>
            </div>
          ),
        },
        { title: 'Enrolled', width: 112, dataIndex: 'enrolledAt', render: (v?: string | null) => <span className="text-nowrap">{fmtDate(v)}</span> },
        { title: 'Completed / Due', width: 136, key: 'done', render: (_, t) => <DoneOrDue t={t} /> },
        {
          title: 'Status', className: 'col-center', width: 156, key: 'status',
          render: (_, t) => <span className={`tenant-status text-nowrap is-${trainingTone(t)}`}><span className="dot" />{statusText(t)}</span>,
        },
        { title: 'Progress', width: 130, dataIndex: 'progressPct', render: (v: number) => <Progress pct={v} /> },
        {
          title: 'Score', className: 'col-center', width: 68, dataIndex: 'score',
          render: (v?: number | null) => (scoreText(v) ? <span className="report-score text-nowrap">{scoreText(v)}</span> : <span className="tenant-muted">-</span>),
        },
        {
          title: 'Certificate', width: 230, key: 'certificate',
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
          title: 'Actions', className: 'col-center', width: 80, key: 'actions',
          render: (_: unknown, t: EmployeeTraining) => (
            <div className="d-inline-flex gap-1">
              {continueOf(t) && (
                <Tooltip title="Continue Course">
                  <Link to={coursePath(t.enrollmentId, 'in_progress')} className="tenant-action is-purple" aria-label={`Continue ${t.courseName}`}>
                    <Play size={14} />
                  </Link>
                </Tooltip>
              )}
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

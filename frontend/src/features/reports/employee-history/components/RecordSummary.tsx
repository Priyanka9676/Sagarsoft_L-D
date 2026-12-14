import type { ReactNode } from 'react'
import { Award, ChevronRight, Clock, Gauge, TriangleAlert } from 'lucide-react'
import type { EmployeeRecordSummary } from '../../../../api/types'
import { ListCard } from '../../../../components/ui/ListCard'

const RADIUS = 52
const LENGTH = 2 * Math.PI * RADIUS

/** The trainings as a ring: completed, in progress and not started share it out; the completion rate sits inside. */
function Ring({ summary: s }: { summary: EmployeeRecordSummary }) {
  const parts = [
    { key: 'done', value: s.completed },
    { key: 'going', value: s.inProgress },
    { key: 'idle', value: s.notStarted },
  ]
  const total = parts.reduce((n, p) => n + p.value, 0)
  const lengths = parts.map((p) => (total ? (p.value / total) * LENGTH : 0))
  return (
    <div className="erd-ring" title={`${Math.round(s.completionRate)}% complete`}>
      <svg viewBox="0 0 120 120" aria-hidden="true">
        <circle className="erd-ring-track" cx="60" cy="60" r={RADIUS} />
        {parts.map((p, i) => p.value > 0 && (
          <circle key={p.key} className={`erd-ring-part is-${p.key}`} cx="60" cy="60" r={RADIUS}
            strokeDasharray={`${lengths[i]} ${LENGTH - lengths[i]}`}
            strokeDashoffset={-lengths.slice(0, i).reduce((n, l) => n + l, 0)} />
        ))}
      </svg>
      <div className="erd-ring-label">
        <strong>{Math.round(s.completionRate)}%</strong>
      </div>
    </div>
  )
}

/** One figure; with `onClick` the whole tile opens the rows it counts. */
function Metric({ icon, tone, label, value, hint, onClick }: {
  icon: ReactNode
  tone: 'blue' | 'slate' | 'amber' | 'red' | 'green'
  label: string
  value: ReactNode
  hint: string
  onClick?: () => void
}) {
  const body = (
    <>
      <span className={`erd-metric-icon is-${tone}`} aria-hidden="true">{icon}</span>
      <span className="erd-metric-label">{label}</span>
      <span className="erd-metric-value">{value}</span>
      <span className="erd-metric-hint">{hint}</span>
      {onClick && <ChevronRight className="erd-metric-go" size={16} aria-hidden="true" />}
    </>
  )
  return onClick
    ? <button type="button" className="erd-metric is-link" onClick={onClick}>{body}</button>
    : <div className="erd-metric">{body}</div>
}

/** The record's figures in one strip: the training ring with its legend, then hours, score, certificates and what is overdue. */
export function RecordSummary({ summary: s, onCertificates, onOverdue }: {
  summary: EmployeeRecordSummary
  onCertificates: () => void
  onOverdue: () => void
}) {
  return (
    <ListCard className="erd-summary">
      <div className="erd-overview">
        <Ring summary={s} />
        <div className="erd-overview-body">
          <h3>{s.trainings} {s.trainings === 1 ? 'training' : 'trainings'}</h3>
          <ul>
            <li className="is-done"><span>Completed</span><b>{s.completed}</b></li>
            <li className="is-going"><span>In progress</span><b>{s.inProgress}</b></li>
            <li className="is-idle"><span>Not started</span><b>{s.notStarted}</b></li>
          </ul>
        </div>
      </div>
      <Metric icon={<Clock size={18} />} tone="blue" label="Training Hours" value={s.trainingHours} hint="Of completed courses" />
      <Metric icon={<Gauge size={18} />} tone="slate" label="Average Score" value={s.averageScore != null ? `${s.averageScore}%` : '-'}
        hint={s.averageScore != null ? 'Final assessments passed' : 'No assessment passed yet'} />
      <Metric icon={<Award size={18} />} tone="amber" label="Certificates" value={s.certificates} hint={`${s.validCertificates} still valid`}
        onClick={s.certificates ? onCertificates : undefined} />
      <Metric icon={<TriangleAlert size={18} />} tone={s.overdue ? 'red' : 'green'} label="Overdue" value={s.overdue}
        hint={s.overdue ? 'Past the due date' : 'Nothing overdue'} onClick={s.overdue ? onOverdue : undefined} />
    </ListCard>
  )
}

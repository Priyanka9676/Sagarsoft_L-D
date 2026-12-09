import { Check, CircleCheck, Circle, CircleX, Lightbulb, X } from 'lucide-react'
import { scoreReport } from '../../api/reports'
import { EmptyBlock, ErrorBlock, LoadingBlock } from '../../components/ui/State'
import { useQuery } from '../../hooks/useQuery'

/** The "View Score" modal body: every final-assessment attempt of an enrollment with each question reviewed. */
export function ScoreReportView({ enrollmentId }: { enrollmentId: number }) {
  const { data, loading, error, refetch } = useQuery((signal) => scoreReport(enrollmentId, signal), `score-report-${enrollmentId}`)
  if (loading && !data) return <LoadingBlock />
  if (error && !data) return <ErrorBlock error={error} onRetry={refetch} />
  if (!data) return null

  return (
    <div className="lms-report-modal">
      <div className="sr-summary">
        <div className="min-w-0">
          <div className="sr-learner">{data.employeeName}</div>
          {data.email && <div className="tenant-muted text-break">{data.email}</div>}
        </div>
        <div className="sr-pass">Pass Score: {data.passScore}%</div>
      </div>

      {data.attempts.length === 0 && <EmptyBlock text="No final assessment attempts have been recorded for this enrollment yet." />}

      {data.attempts.map((a) => (
        <section key={a.attemptNo} className="sr-attempt">
          <header className="sr-attempt-head">
            <div>
              <h3 className="sr-attempt-title">Attempt {a.attemptNo}</h3>
              <div className="tenant-muted">Submitted: {a.submittedAt ? a.submittedAt.slice(0, 16).replace('T', ' ') : '-'}</div>
            </div>
            <div className="d-flex align-items-center flex-wrap gap-3">
              <span className="tenant-muted">
                Score: <strong className="sr-score">{a.scoredMarks}/{a.totalMarks}</strong> ({a.scorePct}%)
              </span>
              <span className={`tenant-status ${a.passed ? 'is-green' : 'is-red'}`}><span className="dot" />{a.passed ? 'Passed' : 'Failed'}</span>
            </div>
          </header>

          <div className="sr-questions">
            {a.questions.map((q, i) => (
              <div key={i} className="sr-item">
                <div className="sr-question">
                  <span className="sr-question-text">{i + 1}. {q.text}</span>
                  <span className="tenant-status is-slate">{q.marks} mark{q.marks === 1 ? '' : 's'}</span>
                  <span className={`tenant-status ${q.isCorrect ? 'is-green' : 'is-red'}`}>
                    {q.isCorrect ? <><Check size={12} /> Correct</> : <><X size={12} /> Incorrect</>}
                  </span>
                </div>
                {q.options.map((o, j) => (
                  <div key={j} className={`sr-option ${o.isCorrect ? 'is-correct' : ''} ${o.selected && !o.isCorrect ? 'is-selected-wrong' : ''}`}>
                    {o.isCorrect ? <CircleCheck size={14} /> : o.selected ? <CircleX size={14} /> : <Circle size={14} />}
                    <span>{o.text}</span>
                    {o.selected && <span className="sr-your-answer">Learner's answer</span>}
                  </div>
                ))}
                {!q.isCorrect && q.explanation && (
                  <div className="sr-explanation d-flex gap-2"><Lightbulb size={14} className="flex-shrink-0 mt-1" /> {q.explanation}</div>
                )}
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}

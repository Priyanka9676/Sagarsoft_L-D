import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Alert, Button, Card, Input } from 'antd'
import { ArrowLeft, CheckCircle2, ClipboardList, Send } from 'lucide-react'
import { ApiError } from '../../api/client'
import { getMyLearning, submitFeedback } from '../../api/self'
import type { FeedbackInput } from '../../api/types'
import { ErrorBlock, LoadingBlock } from '../../components/ui/State'
import { TruncatedText } from '../../components/ui/TruncatedText'
import { useNotify } from '../../hooks/useNotify'
import { useQuery } from '../../hooks/useQuery'
import { ContentLook } from '../learning-management/content/ContentLook'
import { FEEDBACK_SCALE, FEEDBACK_STATEMENTS, OVERALL_RATINGS } from './feedbackForm'
import { learningTabPath } from './learningTabs'

/**
 * Training Feedback as its own page (the source LMS opens it from the Completed card, not in a popup):
 * a statement x agreement radio matrix, an overall rating, an optional comment, then Submit. A successful
 * submit returns the learner to My Learning > Completed.
 */
function FeedbackForm() {
  const { enrollmentId } = useParams()
  const id = Number(enrollmentId)
  const navigate = useNavigate()
  const notify = useNotify()
  const learning = useQuery((s) => getMyLearning('completed', s), 'feedback-completed')
  const item = learning.data?.items.find((i) => i.enrollmentId === id)

  const [ratings, setRatings] = useState<Record<string, number>>({})
  const [overall, setOverall] = useState<FeedbackInput['overallRating'] | null>(null)
  const [improvement, setImprovement] = useState('')
  const [busy, setBusy] = useState(false)
  const [showMissing, setShowMissing] = useState(false)
  const [alreadySent, setAlreadySent] = useState(false)

  const backToLearning = () => navigate(learningTabPath('completed'))
  const missing = FEEDBACK_STATEMENTS.filter((s) => ratings[s.key] == null).map((s) => s.key)
  const incomplete = missing.length > 0 || overall == null

  const submit = async () => {
    if (incomplete) {
      setShowMissing(true)
      const firstKey = missing[0]
      document.getElementById(firstKey ? `fb-row-${firstKey}` : 'fb-overall')?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      return
    }
    setBusy(true)
    try {
      await submitFeedback(id, { ratings, overallRating: overall!, improvementText: improvement.trim() || undefined })
      notify.success('Thank you. Your training feedback has been submitted.')
      backToLearning()
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        notify.info('Feedback was already submitted for this course.')
        setAlreadySent(true)
      } else {
        notify.error(e)
      }
    } finally {
      setBusy(false)
    }
  }

  const back = (
    <Link to={learningTabPath('completed')} className="d-inline-flex align-items-center gap-1 mb-3 feedback-back">
      <ArrowLeft size={15} aria-hidden="true" /> Back to My Learning
    </Link>
  )

  if (!learning.data) {
    return (
      <>
        {back}
        {learning.error ? <ErrorBlock error={learning.error} onRetry={learning.refetch} /> : <LoadingBlock />}
      </>
    )
  }

  if (!item) {
    return (
      <>
        {back}
        <Alert type="info" showIcon message="Feedback is available once you have completed the course." />
      </>
    )
  }

  if (item.feedbackSubmitted || alreadySent) {
    return (
      <>
        {back}
        <Card title={<span className="d-inline-flex align-items-center gap-2"><CheckCircle2 size={18} aria-hidden="true" /> Feedback Submitted</span>}>
          <p className="mb-3" style={{ color: 'var(--tb-sub)' }}>
            You submitted your feedback for <strong>{item.courseName}</strong>. Thank you.
          </p>
          <Button onClick={backToLearning}>Back to My Learning</Button>
        </Card>
      </>
    )
  }

  return (
    <>
      {back}
      <Card
        className="mb-3 feedback-card feedback-hero"
        title={<span className="d-inline-flex align-items-center gap-2"><span className="feedback-title-icon"><ClipboardList size={18} aria-hidden="true" /></span> Training Feedback</span>}
        extra={<TruncatedText className="feedback-course">{item.courseName}</TruncatedText>}
      >
        <p className="feedback-intro">Please provide your feedback on the training program, on the parameters listed below.</p>
        <div className="table-responsive feedback-table-wrap">
          <table className="table align-middle feedback-table">
            <thead>
              <tr>
                <th style={{ minWidth: 280 }}>Statement</th>
                {FEEDBACK_SCALE.map((o) => <th key={o.value} className="text-center feedback-scale-head">{o.label}</th>)}
              </tr>
            </thead>
            <tbody>
              {FEEDBACK_STATEMENTS.map((s) => {
                const unanswered = showMissing && ratings[s.key] == null
                return (
                  <tr key={s.key} id={`fb-row-${s.key}`} className={unanswered ? 'feedback-row-missing' : ratings[s.key] != null ? 'feedback-row-done' : undefined}>
                    <td>
                      {s.text}
                      {unanswered && <span className="feedback-missing-note"> (select a rating)</span>}
                    </td>
                    {FEEDBACK_SCALE.map((o) => (
                      <td key={o.value} className="text-center feedback-choice">
                        {/* the whole cell picks the rating */}
                        <label>
                          <input
                            type="radio"
                            name={s.key}
                            value={o.value}
                            checked={ratings[s.key] === o.value}
                            onChange={() => setRatings((r) => ({ ...r, [s.key]: o.value }))}
                            aria-label={`${s.text}: ${o.label}`}
                          />
                        </label>
                      </td>
                    ))}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </Card>

      <Card className="mb-3 feedback-card">
        <div id="fb-overall" className="feedback-label">How would you rate the training overall?</div>
        <div className="d-flex flex-wrap gap-2 mb-1" role="radiogroup" aria-label="Overall Rating">
          {OVERALL_RATINGS.map((o) => (
            <label key={o.value} className={`d-inline-flex align-items-center gap-2 feedback-overall-option${overall === o.value ? ' is-on' : ''}`}>
              <input type="radio" name="overallRating" value={o.value} checked={overall === o.value} onChange={() => setOverall(o.value)} />
              {o.label}
            </label>
          ))}
        </div>
        {showMissing && overall == null && <div className="feedback-missing-note mb-2">Choose an overall rating.</div>}

        <div className="feedback-label mt-3">What aspects of the training can be improved?</div>
        <Input.TextArea rows={4} maxLength={1000} showCount placeholder="Optional" value={improvement} onChange={(e) => setImprovement(e.target.value)} />
      </Card>

      {showMissing && incomplete && (
        <Alert className="mb-3" type="warning" showIcon message="Please answer every statement and choose an overall rating before submitting." />
      )}
      <div className="d-flex justify-content-end"><Button type="primary" icon={<Send size={14} />} loading={busy} onClick={submit}>Submit Feedback</Button></div>
    </>
  )
}

export default function FeedbackPage() {
  return <ContentLook><FeedbackForm /></ContentLook>
}

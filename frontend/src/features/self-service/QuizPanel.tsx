import { useState } from 'react'
import { Button, Card, Modal } from 'antd'
import { ArrowLeft, ArrowRight, Check, Clock, FilePenLine, ListChecks, Target, XCircle } from 'lucide-react'
import { getQuiz, submitQuiz } from '../../api/self'
import type { QuizResult } from '../../api/types'
import { ErrorBlock, LoadingBlock } from '../../components/ui/State'
import { useNotify } from '../../hooks/useNotify'
import { useQuery } from '../../hooks/useQuery'
import { QuizQuestionCard } from './QuizQuestionCard'


interface QuizPanelProps {
  enrollmentId: number
  courseName: string
  /** pass mark from the course, used when the quiz response does not carry one */
  passScore?: number | null
  onPassed: (r: QuizResult) => void
  /** Completed course: only show the answer preview of a learner who has passed; never offer a paper to take. */
  previewOnly?: boolean
  /** "Back to course" from the answer preview of a learner who has already passed */
  onBackToCourse: () => void
}

/**
 * Final assessment. Questions arrive without answers; the server stores the served order and scores the submission.
 * Flow: intro ("Start Final Assessment") -> one question at a time (Previous / Next, or its number; a question can be
 * skipped and come back to) -> Finish on the last, once all are answered -> confirm -> submit.
 * A pass is the caller's job (onPassed: Completed tab + certificate). A fail stays here: a "Not passed" result with the
 * score and marks, and "Try again" (attempts are not limited). A learner who has already passed gets no paper: the
 * server sends the questions with their correct answers, shown read-only (see the preview below).
 */
export function QuizPanel({ enrollmentId, courseName, passScore, onPassed, previewOnly, onBackToCourse }: QuizPanelProps) {
  const { data, loading, error, refetch } = useQuery((s) => getQuiz(enrollmentId, s), `quiz-${enrollmentId}`)
  const [started, setStarted] = useState(false)
  const [answers, setAnswers] = useState<Record<string, number | number[]>>({})
  const [current, setCurrent] = useState(0)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState<QuizResult | null>(null)
  const notify = useNotify()

  /** A fresh try: clear the last paper's answers and fetch the questions served for it. */
  const tryAgain = () => {
    setFailed(null)
    setAnswers({})
    setCurrent(0)
    setConfirmOpen(false)
    refetch()
  }

  if (failed) {
    const pass = failed.passScore || data?.passScore || passScore
    return (
      <Card style={{ borderRadius: 12, maxWidth: 560 }} className="text-center mx-auto" role="status">
        <XCircle size={44} style={{ color: 'var(--tone-dc2626)' }} aria-hidden="true" />
        <h2 className="fw-bold mt-2 mb-1" style={{ fontSize: 22, color: 'var(--shell-text-900)' }}>Not Passed</h2>
        <p className="mb-1" style={{ fontSize: 16 }}>
          Score: {failed.scorePct}% ({failed.scoredMarks} / {failed.totalMarks} marks)
        </p>
        {pass ? <p className="mb-1" style={{ color: 'var(--shell-text-400)' }}>Pass mark: {pass}%</p> : null}
        <Button type="primary" onClick={tryAgain}>Try Again</Button>
      </Card>
    )
  }


  // loading also covers the refetch after "Try again", so the previous paper's questions are never shown
  if (loading) return <LoadingBlock />
  if (error && !data) return <ErrorBlock error={error} onRetry={refetch} />
  if (!data) return null
  // A completed course whose final assessment was not passed through this quiz (nothing to review): show nothing extra.
  if (previewOnly && !data.passed) return null

  // Already passed: no paper to answer, only the questions with the correct answers (and the author's explanations).
  if (data.passed) {
    return (
      <>
        <Card className="mb-3" style={{ borderRadius: 12 }} role="status">
          <h2 className="fw-bold mb-1" style={{ fontSize: 20, color: 'var(--shell-text-900)' }}>Final Assessment &mdash; {courseName}</h2>
          <p className="mb-0" style={{ color: 'var(--shell-text-400)' }}>
            You have already passed this assessment. These are its questions with the correct answers.
          </p>
        </Card>
        {data.questions.map((q, i) => (
          <QuizQuestionCard
            key={q.id}
            index={i}
            text={q.text}
            options={q.options}
            marks={q.marks}
            multiple={q.multiple}
            correctIndices={q.correctIndices ?? []}
            explanation={q.explanation ?? undefined}
          />
        ))}
        <Button onClick={onBackToCourse}>Back to Course</Button>
      </>
    )
  }

  const total = data.questions.length
  const pass = data.passScore ?? passScore
  const facts = (
    <>
      {pass != null && <span>Pass Score: {pass}%</span>}
      <span>{total} question{total === 1 ? '' : 's'}</span>
      {data.durationMinutes ? <span className="d-inline-flex align-items-center gap-1"><Clock size={13} aria-hidden="true" /> {data.durationMinutes} min</span> : null}
    </>
  )

  if (!started) {
    return (
      <Card className="quiz-intro" style={{ borderRadius: 12 }}>
        <span className="quiz-intro-icon"><FilePenLine size={28} aria-hidden="true" /></span>
        <p className="quiz-intro-text">All Modules Complete.</p>
        <div className="quiz-intro-tiles">
          {pass != null && <div className="quiz-intro-tile"><Target size={16} aria-hidden="true" /><strong>{pass}%</strong><span>Pass Score</span></div>}
          <div className="quiz-intro-tile"><ListChecks size={16} aria-hidden="true" /><strong>{total}</strong><span>Question{total === 1 ? '' : 's'}</span></div>
          {data.durationMinutes ? <div className="quiz-intro-tile"><Clock size={16} aria-hidden="true" /><strong>{data.durationMinutes} min</strong><span>Duration</span></div> : null}
        </div>
        <Button type="primary" size="large" icon={<FilePenLine size={16} />} disabled={total === 0} onClick={() => setStarted(true)}>
          Start Final Assessment
        </Button>
      </Card>
    )
  }

  const isAnswered = (questionId: number | string) => {
    const a = answers[String(questionId)]
    return a !== undefined && !(Array.isArray(a) && a.length === 0)
  }
  const answered = data.questions.filter((x) => isAnswered(x.id)).length
  const position = Math.min(current, total - 1)
  const question = data.questions[position]
  const onLast = position === total - 1

  const submit = async () => {
    setBusy(true)
    try {
      // an emptied checkbox group counts as unanswered, so it is not sent
      const payload = Object.fromEntries(Object.entries(answers).filter(([, a]) => !(Array.isArray(a) && a.length === 0)))
      const r = await submitQuiz(enrollmentId, payload)
      setConfirmOpen(false)
      if (r.passed) onPassed(r)
      else setFailed(r)
    } catch (e) {
      setConfirmOpen(false)
      notify.error(e)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <div className="quiz-bar">
        <div className="quiz-bar-main">
          <h2>Final Assessment &mdash; {courseName}</h2>
          <div className="quiz-bar-facts">{facts}</div>
        </div>
        <div className="quiz-bar-progress">
          <span>{answered} of {total} answered</span>
          <div className="quiz-bar-track" role="progressbar" aria-label="Questions Answered" aria-valuemin={0} aria-valuemax={total} aria-valuenow={answered}>
            <div style={{ width: `${(100 * answered) / total}%` }} />
          </div>
        </div>
      </div>

      {/* Finish opens the confirmation; nothing is submitted by Enter */}
      <form className="quiz-form" aria-label="Final Assessment" onSubmit={(ev) => ev.preventDefault()}>
        <QuizQuestionCard
          key={question.id}
          index={position}
          total={total}
          text={question.text}
          options={question.options}
          marks={question.marks}
          multiple={question.multiple}
          value={answers[String(question.id)]}
          onChange={(v) => setAnswers((a) => ({ ...a, [String(question.id)]: v }))}
        />

        <nav className="quiz-jump" aria-label="Questions">
          {data.questions.map((q, i) => (
            <button
              key={q.id}
              type="button"
              className={`quiz-jump-btn${i === position ? ' is-current' : ''}${isAnswered(q.id) ? ' is-answered' : ''}`}
              aria-label={`Question ${i + 1}, ${isAnswered(q.id) ? 'answered' : 'not answered'}`}
              aria-current={i === position ? 'step' : undefined}
              onClick={() => setCurrent(i)}
            >
              {i + 1}
            </button>
          ))}
        </nav>

        <div className="quiz-actions">
          <Button icon={<ArrowLeft size={14} aria-hidden="true" />} disabled={position === 0} onClick={() => setCurrent(position - 1)}>Previous</Button>
          {/* an unanswered paper is not submitted */}
          {onLast && answered < total && (
            <span role="status" className="quiz-actions-note">Answer every question to finish ({answered} of {total} answered).</span>
          )}
          {onLast ? (
            <Button type="primary" disabled={answered < total} onClick={() => setConfirmOpen(true)}>Finish <Check size={14} aria-hidden="true" /></Button>
          ) : (
            <Button type="primary" onClick={() => setCurrent(position + 1)}>Next <ArrowRight size={14} aria-hidden="true" /></Button>
          )}
        </div>
      </form>

      <Modal
        centered
        open={confirmOpen}
        title="Submit Final Assessment?"
        onCancel={() => { if (!busy) setConfirmOpen(false) }}
        mask={{ closable: !busy }}
        footer={[
          <Button key="back" disabled={busy} onClick={() => setConfirmOpen(false)}>Go Back</Button>,
          <Button key="submit" type="primary" loading={busy} onClick={submit}>Submit Quiz</Button>,
        ]}
      >
        <p>You have answered {answered} of {total} question(s).</p>
        <p className="mb-0" style={{ color: 'var(--shell-text-400)', fontSize: 13 }}>Once submitted, you cannot change your answers.</p>
      </Modal>
    </>
  )
}

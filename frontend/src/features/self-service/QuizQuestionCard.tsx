import type { ReactNode } from 'react'
import { Card, Checkbox, Radio, Tag } from 'antd'
import { CheckCircle2 } from 'lucide-react'

export interface QuizQuestionCardProps {
  /** 0-based position; shown as "1." */
  index: number
  /** Questions in the paper, when they are shown one at a time: heads the card "Question 1 of 5" and draws the options as rows. */
  total?: number
  text: string
  options: string[]
  marks?: number
  /** several correct options: checkboxes instead of radios */
  multiple?: boolean
  /** Answer mode (the learner's final assessment): the picked option index / indexes and the change handler. */
  value?: number | number[]
  onChange?: (value: number | number[]) => void
  /** Review mode (authoring preview): the correct options. Inputs are disabled, ticked and marked; nothing is editable. */
  correctIndices?: number[]
  /** Review mode: chips above the question (type, category...). */
  chips?: ReactNode
  /** Review mode: the author's explanation, shown under the options. */
  explanation?: string
}

const GAP = { display: 'flex', flexDirection: 'column', gap: 8 } as const

/**
 * One question of a quiz form. Used by the learner's final assessment (answer mode) and by the LMS Content preview
 * (review mode), so both show the same form.
 */
export function QuizQuestionCard({
  index, total, text, options, marks, multiple, value, onChange, correctIndices, chips, explanation,
}: QuizQuestionCardProps) {
  const review = correctIndices !== undefined
  const correct = new Set(correctIndices ?? [])
  const choices = options.map((o, idx) => ({
    value: idx,
    label: review && correct.has(idx)
      ? <span className="d-inline-flex align-items-center gap-1" style={{ color: 'var(--tone-16a34a)', fontWeight: 600 }}>{o} <CheckCircle2 size={14} aria-label="Correct Answer" /></span>
      : o,
  }))

  const stepped = total != null
  const groupClass = stepped ? 'quiz-options' : 'mt-2'
  const markTag = marks != null && <Tag className={stepped ? 'm-0' : 'mb-3'}>{marks} mark{marks === 1 ? '' : 's'}</Tag>

  return (
    <Card className={stepped ? 'mb-3 quiz-question' : 'mb-3'} style={{ borderRadius: 12 }} data-testid="quiz-question">
      {chips ? <div className="d-flex flex-wrap align-items-center gap-2 mb-2">{chips}</div> : null}
      {stepped ? (
        <>
          <div className="quiz-question-top">
            <span className="quiz-question-count">Question {index + 1} of {total}</span>
            {markTag}
          </div>
          <div className="quiz-question-text">{text}</div>
          {multiple && <div className="quiz-question-hint">Select all that apply</div>}
        </>
      ) : (
        <>
          <div className="fw-bold mb-1" style={{ color: 'var(--shell-text-900)' }}>{index + 1}. {text}</div>
          {markTag}
        </>
      )}
      {multiple ? (
        <Checkbox.Group
          className={groupClass}
          style={GAP}
          disabled={review}
          value={review ? [...correct] : (Array.isArray(value) ? value : [])}
          onChange={(v) => onChange?.(v as number[])}
          options={choices}
        />
      ) : (
        <Radio.Group
          className={groupClass}
          style={GAP}
          disabled={review}
          value={review ? correctIndices![0] : (typeof value === 'number' ? value : undefined)}
          onChange={(e) => onChange?.(e.target.value as number)}
          options={choices}
        />
      )}
      {review && explanation ? <p className="mt-3 mb-0 fst-italic" style={{ color: 'var(--shell-text-400)' }}>{explanation}</p> : null}
    </Card>
  )
}

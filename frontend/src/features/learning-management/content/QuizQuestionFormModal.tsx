import { useMemo, useState } from 'react'
import { Button, Checkbox, Form, Input, Radio } from 'antd'
import { Select } from '../../../components/ui/Select'
import { HelpCircle, ListChecks, Plus, Trash2 } from 'lucide-react'
import { BrandModal } from '../../../components/ui/BrandModal'
import { scrollToFirstError } from '../../../components/ui/scrollToError'
import { FieldLabel as L } from '../../../components/ui/FieldLabel'
import { FormSection } from './CourseFormLayout'
import { createQuizQuestion, updateQuizQuestion } from '../../../api/authoring'
import type { ContentQuizQuestion, CourseDetail, QuizType, TenantQuizInput } from '../../../api/types'
import { useNotify } from '../../../hooks/useNotify'
import { isNotFound } from './useContentCourses'

const MAX_OPTIONS = 6
const DEFAULT_CATEGORY = 'Final Assessment'
const TYPE_OPTIONS: { value: QuizType; label: string }[] = [
  { value: 'true false', label: 'True / False' },
  { value: 'single choice', label: 'Single Choice' },
  { value: 'multi choice', label: 'Multiple Choice' },
]

/** The options and which of them are correct (one index, or two or more for a multiple-choice question). */
interface Answers { options: string[]; correct: number[] }
interface Values {
  type: QuizType
  moduleId: number | null
  category: string
  text: string
  marks: string
  answers: Answers
  explanation: string
}

/** After a failed save, bring the first invalid field into view and focus it - the platform's behaviour. */
const showFirstError = () => scrollToFirstError(document.activeElement?.closest<HTMLElement>('.ant-modal-body') ?? document.querySelector<HTMLElement>('.ant-modal.brand-modal .ant-modal-body'))

const reject = (message: string | null) => (message ? Promise.reject(new Error(message)) : Promise.resolve())

const initialOf = (q?: ContentQuizQuestion): Values => ({
  type: (q?.type as QuizType | undefined) ?? 'single choice',
  moduleId: q?.moduleId ?? null,
  category: q?.category ?? DEFAULT_CATEGORY,
  text: q?.text ?? '',
  marks: String(q?.marks ?? 1),
  answers: q
    ? { options: q.type === 'true false' ? ['True', 'False'] : [...q.options], correct: q.type === 'multi choice' ? [...q.correctIndices] : [q.correctIndex] }
    : { options: ['', ''], correct: [0] },
  explanation: q?.explanation ?? '',
})

/** The options editor: a fixed True / False pair, or 2-6 typed options with a radio (one answer) or tick boxes (several). */
function AnswersInput({ type, value, onChange, rowErrors = {} }: { type: QuizType; value?: Answers; onChange?: (v: Answers) => void; rowErrors?: Record<number, string> }) {
  const answers = value ?? { options: ['', ''], correct: [0] }
  const set = (patch: Partial<Answers>) => onChange?.({ ...answers, ...patch })
  const setOption = (i: number, text: string) => set({ options: answers.options.map((o, idx) => (idx === i ? text : o)) })
  const remove = (i: number) =>
    set({
      options: answers.options.filter((_, idx) => idx !== i),
      correct: answers.correct.filter((x) => x !== i).map((x) => (x > i ? x - 1 : x)),
    })
  const toggle = (i: number) => set({ correct: answers.correct.includes(i) ? answers.correct.filter((x) => x !== i) : [...answers.correct, i].sort((a, b) => a - b) })

  if (type === 'true false') {
    return (
      <Radio.Group value={answers.correct[0] ?? 0} onChange={(e) => set({ correct: [e.target.value] })}>
        <Radio value={0}>True</Radio>
        <Radio value={1}>False</Radio>
      </Radio.Group>
    )
  }
  return (
    <div>
      <div className="d-flex flex-column gap-2">
        {answers.options.map((opt, i) => (
          <div key={i} className={`qa-row${answers.correct.includes(i) ? ' is-correct' : ''}`}>
            {type === 'multi choice'
              ? <Checkbox checked={answers.correct.includes(i)} onChange={() => toggle(i)} aria-label={`Option ${i + 1} is correct`} />
              : <Radio checked={answers.correct[0] === i} onChange={() => set({ correct: [i] })} aria-label={`Option ${i + 1} is correct`} />}
            <span className="qa-letter" aria-hidden="true">{String.fromCharCode(65 + i)}</span>
            <div className="flex-grow-1">
              <Input aria-label={`Option ${i + 1}`} value={opt} onChange={(e) => setOption(i, e.target.value)} status={rowErrors[i] ? 'error' : undefined} placeholder={`Enter option ${i + 1}`} />
              {rowErrors[i] && <div data-field-error style={{ fontSize: 12, lineHeight: '16px', color: 'var(--tone-dc2626)', marginTop: 6 }}>{rowErrors[i]}</div>}
            </div>
            {answers.options.length > 2 && <Button type="text" danger icon={<Trash2 size={15} />} onClick={() => remove(i)} aria-label={`Remove option ${i + 1}`} />}
          </div>
        ))}
      </div>
      {answers.options.length < MAX_OPTIONS && (
        <Button type="link" icon={<Plus size={14} />} onClick={() => set({ options: [...answers.options, ''] })} className="p-0 mt-2">Add Option</Button>
      )}
    </div>
  )
}

/** Per-row problems (empty / repeated option) and the problem with the answers as a whole. */
function checkAnswers(type: QuizType, a: Answers | undefined): { rows: Record<number, string>; whole: string | null } {
  const rows: Record<number, string> = {}
  if (type === 'true false') return { rows, whole: null }
  const options = (a?.options ?? []).map((o) => o.trim())
  let whole: string | null = options.length < 2 ? 'Add at least two options.' : null
  const seen = new Map<string, number>()
  options.forEach((o, i) => {
    if (!o) rows[i] = `Option ${i + 1} is empty.`
    else if (seen.has(o.toLowerCase())) rows[i] = `Option ${i + 1} repeats option ${(seen.get(o.toLowerCase()) ?? 0) + 1}.`
    else seen.set(o.toLowerCase(), i)
  })
  const correct = (a?.correct ?? []).filter((i) => i < options.length)
  if (type === 'multi choice') {
    if (correct.length < 2) whole = 'Tick at least two correct answers.'
    else if (correct.some((i) => !options[i])) whole = 'A correct answer cannot be an empty option.'
  } else if (correct.length === 0 || (!rows[correct[0]] && !options[correct[0]])) whole = 'Select the correct answer.'
  return { rows, whole }
}

/** Add / Edit a quiz question of a course the tenant created. The question stays in its course; its module may change. */
export function QuizQuestionFormModal({
  open, course, question, onClose, onSaved,
}: {
  open: boolean
  course: CourseDetail
  /** present when editing */
  question?: ContentQuizQuestion
  onClose: () => void
  onSaved: () => void
}) {
  const notify = useNotify()
  const [form] = Form.useForm<Values>()
  const initial = useMemo(() => initialOf(question), [question])
  const type = Form.useWatch('type', form) ?? initial.type
  const [busy, setBusy] = useState(false)
  const [rowErrors, setRowErrors] = useState<Record<number, string>>({})
  // Checked on save; editing a field clears its message (the platform's question form works the same way).
  const clearChanged = (changed: Partial<Values>) => {
    const names = Object.keys(changed) as (keyof Values)[]
    form.setFields(names.map((name) => ({ name, errors: [] })))
    if (names.includes('answers')) setRowErrors({})
  }

  // Switching type must not carry a stale answer across: True/False only allows 0 or 1, and multi choice needs its own ticks.
  const changeType = (next: QuizType) => {
    const cur: Answers = form.getFieldValue('answers') ?? initial.answers
    if (next === 'true false') form.setFieldValue('answers', { options: ['True', 'False'], correct: [0] })
    else if (type === 'true false') form.setFieldValue('answers', { options: ['', ''], correct: next === 'multi choice' ? [] : [0] })
    else form.setFieldValue('answers', { ...cur, correct: next === 'multi choice' ? cur.correct : cur.correct.slice(0, 1).length ? cur.correct.slice(0, 1) : [0] })
    form.setFields([{ name: 'answers', errors: [] }])
    setRowErrors({})
  }

  const submit = async () => {
    setRowErrors(checkAnswers(form.getFieldValue('type'), form.getFieldValue('answers')).rows)
    let v: Values
    try { v = await form.validateFields() } catch { return }
    const options = v.type === 'true false' ? ['True', 'False'] : v.answers.options.map((o) => o.trim())
    const correct = v.answers.correct.filter((i) => i < options.length).sort((a, b) => a - b)
    const base = {
      moduleId: initial.moduleId ?? null, // not on the form: unchanged on edit, final assessment for a new question
      type: v.type,
      category: v.category.trim() || DEFAULT_CATEGORY,
      text: v.text.trim(),
      options,
      correctIndex: correct[0] ?? 0,
      correctIndices: v.type === 'multi choice' ? correct : [correct[0] ?? 0],
      marks: Number(v.marks),
      explanation: v.explanation.trim(),
    }
    setBusy(true)
    try {
      if (!question) {
        const body: TenantQuizInput = base
        await createQuizQuestion(course.id, body)
        notify.success('Question Created', base.text.slice(0, 80))
      } else {
        const body: Partial<TenantQuizInput> = {}
        if (base.moduleId !== (question.moduleId ?? null)) body.moduleId = base.moduleId
        if (base.type !== question.type) body.type = base.type
        if (base.category !== question.category) body.category = base.category
        if (base.text !== question.text) body.text = base.text
        if (base.marks !== question.marks) body.marks = base.marks
        if (base.explanation !== (question.explanation ?? '')) body.explanation = base.explanation
        const answersChanged =
          base.type !== question.type ||
          JSON.stringify(base.options) !== JSON.stringify(question.options) ||
          JSON.stringify(base.correctIndices) !== JSON.stringify(question.correctIndices)
        if (answersChanged) {
          body.options = base.options
          body.correctIndex = base.correctIndex
          body.correctIndices = base.correctIndices
        }
        if (Object.keys(body).length === 0) { onClose(); return }
        await updateQuizQuestion(course.id, question.id, body)
        notify.success('Question Updated', base.text.slice(0, 80))
      }
      onSaved()
      onClose()
    } catch (e) {
      if (!notify.fieldErrors(form, e)) notify.error(e)
      if (isNotFound(e)) { onSaved(); onClose() }
    } finally {
      setBusy(false)
    }
  }

  return (
    <BrandModal
      open={open}
      title={question ? 'Edit Question' : 'Create New Question'}
      subtitle="A question for a course quiz"
      icon={<HelpCircle size={20} />}
      footer={null}
      className="cf-modal"
      width={1100}
      onCancel={busy ? undefined : onClose}
      destroyOnHidden
    >
      {/* Same popup look as the module form: the question and its answers side by side, buttons pinned to the bottom. */}
      <Form<Values>
        form={form}
        layout="vertical"
        requiredMark={false}
        validateTrigger={[]}
        onValuesChange={clearChanged}
        initialValues={initial}
        onFinish={() => void submit()}
        onFinishFailed={() => { setRowErrors(checkAnswers(form.getFieldValue('type'), form.getFieldValue('answers')).rows); showFirstError() }}
        className="d-flex flex-column"
        style={{ minHeight: 'min(640px, calc(100vh - 190px))' }}
      >
        <div className="cf-sections cf-two">
          <FormSection id="question" icon={<HelpCircle size={18} />} title="Question" note="What learners are asked, and what it is worth">
            <div className="row g-3">
              <div className="col-md-6">
                <Form.Item label={<L label="Course" required />}>
                  <Select aria-label="Course" disabled value={course.id} options={[{ value: course.id, label: course.name }]} />
                </Form.Item>
              </div>
              <div className="col-md-6">
                <Form.Item name="category" label={<L label="Category" />} rules={[{ max: 80, message: 'Category must be 80 characters or fewer.' }]}>
                  <Input placeholder="Enter category" />
                </Form.Item>
              </div>
            </div>

            <Form.Item
              name="text"
              label={<L label="Question" required />}
              rules={[{ validator: (_, v: string) => { const n = (v ?? '').trim().length; return reject(n === 0 ? 'Question text is required.' : n < 3 ? 'Question text must be at least 3 characters.' : n > 1000 ? 'Question text must be 1000 characters or fewer.' : null) } }]}
            >
              <Input.TextArea rows={3} placeholder="Enter question text" />
            </Form.Item>

            <div className="row g-3">
              <div className="col-md-6">
                <Form.Item name="type" label={<L label="Type" />}>
                  <Select aria-label="Question Type" options={TYPE_OPTIONS} onChange={changeType} />
                </Form.Item>
              </div>
              <div className="col-md-6">
                <Form.Item
                  name="marks"
                  label={<L label="Marks" />}
                  rules={[{ validator: (_, v: string) => reject(/^\d+$/.test((v ?? '').trim()) && Number(v) >= 1 && Number(v) <= 100 ? null : 'Marks must be a whole number from 1 to 100.') }]}
                >
                  <Input inputMode="numeric" maxLength={3} />
                </Form.Item>
              </div>
            </div>
          </FormSection>

          <FormSection id="answers" icon={<ListChecks size={18} />} title="Answers" note="The choices, the correct one and why">
            <Form.Item
              name="answers"
              label={
                <L
                  label={type === 'true false' ? 'Correct Answer' : 'Options'}
                  required
                  hint={type === 'multi choice' ? 'Tick every correct answer (at least two)' : type === 'single choice' ? 'Select the radio button next to the correct answer' : undefined}
                />
              }
              rules={[({ getFieldValue }) => ({ validator: (_, v: Answers) => { const r = checkAnswers(getFieldValue('type'), v); return r.whole ? reject(r.whole) : Object.keys(r.rows).length ? Promise.reject(new Error('')) : Promise.resolve() } })]}
            >
              <AnswersInput type={type} rowErrors={rowErrors} />
            </Form.Item>

            <Form.Item name="explanation" label={<L label="Explanation" optional hint="Shown to learners after grading." />} rules={[{ max: 1000, message: 'Explanation must be 1000 characters or fewer.' }]}>
              <Input.TextArea rows={3} placeholder="Enter explanation" />
            </Form.Item>
          </FormSection>
        </div>

        <div className="cf-footer mt-auto">
          <div className="cf-progress">Fields marked * are required</div>
          <div className="cf-footer-actions">
            <Button onClick={onClose} disabled={busy}>Cancel</Button>
            <Button type="primary" htmlType="submit" loading={busy}>
              {busy ? 'Saving…' : question ? 'Save Changes' : 'Create Question'}
            </Button>
          </div>
        </div>
      </Form>
    </BrandModal>
  )
}

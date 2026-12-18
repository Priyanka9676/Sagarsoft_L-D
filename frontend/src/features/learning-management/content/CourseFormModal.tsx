import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { AutoComplete, Button, Checkbox, Form, Input } from 'antd'
import { Select } from '../../../components/ui/Select'
import { Award, BookOpen, Compass, FileText, ImagePlus, ListChecks, X } from 'lucide-react'
import { BrandModal } from '../../../components/ui/BrandModal'
import { scrollToFirstError } from '../../../components/ui/scrollToError'
import { FieldLabel } from '../../../components/ui/FieldLabel'
import { FormSection, StepNav } from './CourseFormLayout'
import { CourseLivePreview } from './CourseLivePreview'
import { KeywordsInput } from './KeywordsInput'
import { defaultCoverUrl } from './courseCover'
import { createCourse, updateCourse, uploadCover } from '../../../api/authoring'
import { ApiError } from '../../../api/client'
import type { AuthoringOptions, CourseDetail, TenantCourse, TenantCourseInput, TenantCourseUpdate } from '../../../api/types'
import { useAuth } from '../../../auth/AuthContext'
import { P } from '../../../auth/privileges'
import { absoluteUrl } from '../../../config/env'
import { useNotify } from '../../../hooks/useNotify'
import {
  CERT_MONTHS_DEFAULT, CERT_MONTHS_MAX, CODE_MAX, COVER_MAX_MB, DESCRIPTION_MAX, INSTRUCTOR_MAX, KEYWORD_MAX, KEYWORDS_MAX,
  LANGUAGE_MAX, OUTCOME_MAX, OUTCOMES_MAX, TITLE_MAX,
  normalizeCode, normalizeQuizCount, normalizeTags, validateCategory, validateCertMonths, validateCode, validateCoverFile,
  validateDuration, validateNameText, validateOutcomes, validatePassScore, validateQuizCount, validateTags, validateTitle,
} from './courseValidation'
import { isNotFound } from './useContentCourses'

/** The course form's catalog choices (AuthoringOptions): fixed levels and delivery modes, and suggested languages. */
export type CatalogOptions = Pick<AuthoringOptions, 'levels' | 'deliveryModes' | 'languageOptions'>

interface Values {
  name: string
  code: string
  category?: string
  coverImage?: string
  description: string
  learningOutcomes: string[]
  includeAssessment: boolean
  passScore: string
  durationHours: string
  quizQuestionCount: string
  certValidMonths: string
  completionMessage: string
  /** the template's certificateId: what is saved (its name can change, and an edit makes a new version of it) */
  certificateId: string | undefined
  // catalog details: what the Course Catalog searches and filters by
  level?: string
  deliveryMode?: string
  instructorName: string
  language: string
  keywords: string[]
  enrollmentOpen: boolean
}

/** The backend's stock completion message: not authored by anyone, so the form leaves the field empty for it. */
const DEFAULT_COMPLETION_MESSAGE = 'Great job! You have completed this course.'
const authoredCompletionMessage = (message?: string | null) =>
  !message || message.trim().toLowerCase() === DEFAULT_COMPLETION_MESSAGE.toLowerCase() ? '' : message

/** The form's starting values; the same object is the baseline an edit is compared with (only changes are sent). */
/** Shown when the organisation has no certificate template yet: a course needs one, so it must be made first. */
const NO_CERTIFICATES = 'No certificate templates found. Create a template first.'

/** The empty-list message, with a small link to the Certificate tab where a template is made (for those who may open it). */
function NoCertificates() {
  const { has } = useAuth()
  return (
    <span>
      {NO_CERTIFICATES}
      {has(P.settingsManage) && <> <Link to="/admin?tab=certificate">Go to Certificates</Link></>}
    </span>
  )
}

const initialOf = (course?: CourseDetail): Values => ({
  name: course?.name ?? '',
  code: course?.code ?? '',
  category: course?.category,
  coverImage: undefined,
  description: course?.description ?? '',
  learningOutcomes: course?.learningOutcomes?.length ? [...course.learningOutcomes, ''] : [''],
  // a new course starts without an assessment; an existing one has it when its pass score is above 0
  includeAssessment: course ? (course.passScore ?? 0) > 0 : false,
  passScore: course ? String(course.passScore ?? 0) : '',
  durationHours: course?.durationHours != null ? String(course.durationHours) : '',
  // prefilled from the course SETTING (quizQuestionsPerAttempt); the course's quizQuestionCount is the real number of questions
  quizQuestionCount: course?.quizQuestionsPerAttempt ?? '',
  certValidMonths: course ? (course.certValidMonths != null ? String(course.certValidMonths) : '') : String(CERT_MONTHS_DEFAULT),
  completionMessage: authoredCompletionMessage(course?.completionMessage),
  // nothing is pre-selected on a new course: the tenant picks one of its own templates (the field is required)
  // only a course the tenant made is edited here, so it is the course's own certificate (not the tenant's)
  certificateId: course?.courseCertificateId ?? course?.certificateId ?? undefined,
  level: course?.level || undefined,
  deliveryMode: course?.deliveryMode ?? undefined,
  instructorName: course?.instructorName ?? '',
  language: course?.language ?? '',
  keywords: course?.keywords ?? [],
  enrollmentOpen: course?.enrollmentOpen ?? true,
})

const sameList = (a: readonly string[], b: readonly string[]) => JSON.stringify(normalizeTags(a)) === JSON.stringify(normalizeTags(b))
const oneLine = (v: string) => v.trim().replace(/\s+/g, ' ')
/** Options of a suggestion list. */
const tagOptions = (values?: string[]) => (values ?? []).map((v) => ({ value: v, label: v }))
/** A course keeps a level / delivery mode it already has even when it is not one of today's choices. */
const withCurrent = (list: string[] | undefined, current?: string | null) => {
  const all = list ?? []
  return current && !all.includes(current) ? [current, ...all] : all
}

/** After a failed save, bring the first invalid field into view and focus it - the platform's behaviour. */
const showFirstError = () => scrollToFirstError(document.activeElement?.closest<HTMLElement>('.ant-modal-body') ?? document.querySelector<HTMLElement>('.ant-modal.brand-modal .ant-modal-body'))

const reject = (message: string | null) => (message ? Promise.reject(new Error(message)) : Promise.resolve())

/** "What you'll learn": a list of inputs with one trailing blank to type the next one in; blanks are dropped on save. */
function OutcomesInput({ value = [''], onChange, forceShow }: { value?: string[]; onChange?: (v: string[]) => void; forceShow?: boolean }) {
  const [blurred, setBlurred] = useState(false) // errors appear after the first blur or a save attempt
  const errors = blurred || forceShow ? validateOutcomes(value) : {}
  const update = (i: number, text: string) => {
    const next = [...value]
    next[i] = text
    if (i === next.length - 1 && text.trim()) next.push('')
    onChange?.(next)
  }
  const remove = (i: number) => onChange?.(value.length > 1 ? value.filter((_, idx) => idx !== i) : [''])
  return (
    <div className="d-flex flex-column gap-2">
      {value.map((outcome, i) => (
        <div key={i}>
          <div className="d-flex align-items-center gap-2">
            <Input
              aria-label={`Outcome ${i + 1}`}
              value={outcome}
              onChange={(e) => update(i, e.target.value)}
              onBlur={() => setBlurred(true)}
              maxLength={OUTCOME_MAX}
              status={errors[i] ? 'error' : undefined}
              placeholder="Enter an outcome"
            />
            {(outcome || value.length > 1) && <Button type="text" danger size="small" icon={<X size={14} />} aria-label={`Remove outcome ${i + 1}`} onClick={() => remove(i)} />}
          </div>
          {errors[i] && <div data-field-error style={{ fontSize: 12, lineHeight: '16px', color: 'var(--tone-dc2626)', marginTop: 6 }}>{errors[i]}</div>}
        </div>
      ))}
    </div>
  )
}

/** The cover picker. Uploads the file at once on pick; the returned file name is the form value. */
function CoverInput({ value, onChange, currentUrl, category, onBusyChange, onPreviewChange }: { value?: string; onChange?: (v: string | undefined) => void; currentUrl: string | null; category?: string; onBusyChange: (busy: boolean) => void; onPreviewChange: (url: string | null) => void }) {
  const notify = useNotify()
  const input = useRef<HTMLInputElement>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const [uploading, setUploading] = useState(false)
  const [problem, setProblem] = useState('')
  const [drag, setDrag] = useState(false)
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview) }, [preview])

  const pick = async (file: File | undefined) => {
    if (!file) return
    setProblem('')
    const bad = await validateCoverFile(file)
    if (bad) { setProblem(bad); return }
    setUploading(true)
    onBusyChange(true)
    try {
      const { coverImage } = await uploadCover(file)
      const url = URL.createObjectURL(file)
      setPreview(url)
      onPreviewChange(url)
      onChange?.(coverImage)
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'The upload failed.')
      if (!(e instanceof ApiError && e.status === 422)) notify.error(e)
    } finally {
      setUploading(false)
      onBusyChange(false)
      if (input.current) input.current.value = '' // lets the same file be chosen again
    }
  }
  const remove = () => { setPreview(null); onPreviewChange(null); setProblem(''); onChange?.(undefined) }

  const shown = preview ?? (value === undefined ? currentUrl : null)
  return (
    <>
      <div
        role="button"
        tabIndex={0}
        aria-label="Upload Cover Image"
        onClick={() => input.current?.click()}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.current?.click() } }}
        onDragOver={(e) => { e.preventDefault(); setDrag(true) }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); void pick(e.dataTransfer.files?.[0]) }}
        className="position-relative overflow-hidden"
        style={{
          width: '100%', height: 200, cursor: 'pointer', borderRadius: 12,
          border: shown ? '1px solid var(--shell-line-100)' : `2px dashed ${drag ? 'var(--shell-primary)' : 'var(--shell-line-300)'}`,
          background: shown ? 'var(--shell-page)' : drag ? 'var(--shell-tint-100)' : 'var(--shell-tint-50)',
          transition: 'background 120ms, border-color 120ms',
        }}
      >
        {shown && !uploading ? (
          <>
            <img src={shown} alt="Cover preview" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
            <div className="position-absolute top-0 end-0 p-2 d-flex gap-2">
              <Button size="small" icon={<ImagePlus size={12} />} onClick={(e) => { e.stopPropagation(); input.current?.click() }}>Change</Button>
              {preview && <Button size="small" danger icon={<X size={12} />} onClick={(e) => { e.stopPropagation(); remove() }}>Remove</Button>}
            </div>
          </>
        ) : category && !uploading ? (
          // Nothing uploaded: preview the category's default cover, which is what learners will see.
          <>
            <img src={defaultCoverUrl(category)} alt="Default cover preview" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
            <div
              className="position-absolute top-0 start-0 w-100 h-100 d-flex flex-column align-items-center justify-content-center text-center px-3"
              style={{ background: drag ? 'color-mix(in srgb, var(--shell-shade) 62%, transparent)' : 'color-mix(in srgb, var(--shell-shade) 42%, transparent)', color: '#fff', transition: 'background 120ms' }}
            >
              <ImagePlus size={28} aria-hidden="true" />
              <span className="small fw-semibold mt-2">Default cover for {category}</span>
              <span className="small mt-1" style={{ opacity: 0.85 }}>Click or drag an image here to use your own · up to {COVER_MAX_MB} MB</span>
            </div>
          </>
        ) : (
          <div className="d-flex flex-column align-items-center justify-content-center h-100 text-center px-3">
            {uploading ? (
              <span className="small fw-semibold" style={{ color: 'var(--shell-primary)' }}>Uploading…</span>
            ) : (
              <>
                <ImagePlus size={32} color="var(--shell-text-400)" aria-hidden="true" />
                <span className="small fw-semibold mt-2" style={{ color: 'var(--shell-primary)' }}>Click to upload or drag an image here</span>
                <span className="small text-secondary mt-1">PNG, JPG, GIF or WEBP · up to {COVER_MAX_MB} MB</span>
              </>
            )}
          </div>
        )}
      </div>
      <input ref={input} type="file" accept="image/png,image/jpeg,image/gif,image/webp" className="d-none" aria-label="Cover Image File" onChange={(e) => void pick(e.target.files?.[0])} />
      {problem && <div data-field-error style={{ fontSize: 12, lineHeight: '16px', color: 'var(--tone-dc2626)', marginTop: 6 }}>{problem}</div>}
    </>
  )
}

/** New / Edit course (ported from the platform's course form). Edits send only the fields that changed. */
export function CourseFormModal({
  open, course, categoryTypes, certificateTemplateOptions = [], catalogOptions = {}, onClose, onSaved, onStale,
}: {
  open: boolean
  /** present when editing a course the tenant created */
  course?: CourseDetail
  categoryTypes: string[]
  /** difficulty levels, delivery modes and the suggested languages */
  catalogOptions?: CatalogOptions
  /** the certificate templates a course can use, by id: the default, then the active ones made in this LMS (Admin Panel > Certificate) */
  certificateTemplateOptions?: { id: number; certificateId: string; name: string; isDefault?: boolean }[]
  onClose: () => void
  onSaved: (saved: TenantCourse, created: boolean) => void
  /** the course is gone or not the tenant's (404): the lists are out of date */
  onStale?: () => void
}) {
  const notify = useNotify()
  const [form] = Form.useForm<Values>()
  const initial = useMemo(() => initialOf(course), [course])
  const [busy, setBusy] = useState(false)
  const [uploading, setUploading] = useState(false)
  const category = Form.useWatch('category', form)
  const includeAssessment = Form.useWatch('includeAssessment', form) ?? initial.includeAssessment
  const [submitted, setSubmitted] = useState(false)
  const [coverPreview, setCoverPreview] = useState<string | null>(null)
  // Fields are checked when left; once a field shows an error it is re-checked on every change until it is fixed.
  const recheck = (changed: Partial<Values>) => {
    const names = (Object.keys(changed) as (keyof Values)[]).filter((n) => form.getFieldError(n).length > 0)
    if (names.length) form.validateFields(names).catch(() => undefined)
  }
  const categories = useMemo(() => (course && !categoryTypes.includes(course.category) ? [course.category, ...categoryTypes] : categoryTypes), [course, categoryTypes])
  // The list is exactly what the API gave (this organisation's own active templates): nothing is added to it. A course
  // keeps the template it already has (the default, or one deactivated since) until another one is picked.
  const templates = certificateTemplateOptions
  const levels = useMemo(() => withCurrent(catalogOptions.levels, course?.level), [catalogOptions.levels, course?.level])
  const deliveryModes = useMemo(() => withCurrent(catalogOptions.deliveryModes, course?.deliveryMode), [catalogOptions.deliveryModes, course?.deliveryMode])

  // What the step bar ticks and the footer counts: the required fields that have something in them.
  const all = Form.useWatch([], form) as Partial<Values> | undefined
  const now: Partial<Values> = { ...initial, ...all }
  const filled = (v?: string) => !!v?.trim()
  const basics = [filled(now.name), filled(now.code), filled(now.category)]
  const catalog = [filled(now.level), filled(now.deliveryMode)]
  const assessment = [filled(now.certificateId), ...(now.includeAssessment ? [filled(now.passScore)] : [])]
  const required = [...basics, ...catalog, ...assessment]
  const missing = required.filter((ok) => !ok).length
  const steps = [
    { id: 'basics', label: 'Basics', done: basics.every(Boolean) },
    { id: 'outcomes', label: 'Outcomes', done: !!now.learningOutcomes?.some(filled) },
    { id: 'catalog', label: 'Catalog', done: catalog.every(Boolean) },
    { id: 'assessment', label: 'Certificate', done: assessment.every(Boolean) },
    { id: 'cover', label: 'Cover', done: !!now.coverImage || !!course?.coverImageUrl },
  ]

  const submit = async () => {
    setSubmitted(true)
    let v: Values
    try { v = await form.validateFields() } catch { return }
    // without an assessment: no pass score (0 = none) and no quiz question setting
    const passScore = v.includeAssessment ? v.passScore.trim() : '0'
    const quizCount = v.includeAssessment ? normalizeQuizCount(v.quizQuestionCount) : normalizeQuizCount('')
    const outcomes = v.learningOutcomes.map((o) => o.trim()).filter(Boolean)
    setBusy(true)
    try {
      if (!course) {
        const body: TenantCourseInput = { name: v.name.trim().replace(/\s+/g, ' '), category: v.category! }
        if (v.code.trim()) body.code = v.code.trim()
        if (v.description.trim()) body.description = v.description.trim()
        if (outcomes.length) body.learningOutcomes = outcomes
        if (passScore) body.passScore = Number(passScore)
        if (v.durationHours.trim()) body.durationHours = Number(v.durationHours)
        if (quizCount) body.quizQuestionCount = quizCount
        if (v.certValidMonths.trim()) body.certValidMonths = Number(v.certValidMonths)
        if (v.coverImage) body.coverImage = v.coverImage
        if (v.certificateId !== undefined) body.certificateId = v.certificateId
        if (v.level) body.level = v.level
        if (v.deliveryMode) body.deliveryMode = v.deliveryMode
        if (oneLine(v.instructorName)) body.instructorName = oneLine(v.instructorName)
        if (oneLine(v.language)) body.language = oneLine(v.language)
        if (normalizeTags(v.keywords).length) body.keywords = normalizeTags(v.keywords)
        if (!v.enrollmentOpen) body.enrollmentOpen = false // open is the default
        const saved = await createCourse(body)
        notify.success(saved.approvalStatus === 'draft' ? 'Course Saved as Draft' : 'Course Created', body.name)
        onSaved(saved, true)
      } else {
        const body: TenantCourseUpdate = {}
        const name = v.name.trim().replace(/\s+/g, ' ')
        if (name !== initial.name) body.name = name
        if (v.category !== initial.category) body.category = v.category
        if (v.description.trim() !== initial.description.trim()) body.description = v.description.trim()
        if (JSON.stringify(outcomes) !== JSON.stringify(initial.learningOutcomes.map((o) => o.trim()).filter(Boolean))) body.learningOutcomes = outcomes
        if (passScore !== initial.passScore && passScore) body.passScore = Number(passScore)
        // a cleared duration or validity is sent as null, so it is saved empty (no duration / never expires)
        if (v.durationHours.trim() !== initial.durationHours) body.durationHours = v.durationHours.trim() ? Number(v.durationHours) : null
        if (quizCount !== initial.quizQuestionCount) body.quizQuestionCount = quizCount
        if (v.certValidMonths.trim() !== initial.certValidMonths) body.certValidMonths = v.certValidMonths.trim() ? Number(v.certValidMonths) : null
        if (v.coverImage) body.coverImage = v.coverImage // omitted = keep the current cover
        if (v.certificateId !== undefined && v.certificateId !== initial.certificateId) body.certificateId = v.certificateId
        // catalog details: a cleared text is sent as null, a cleared list as []
        if (v.level !== initial.level) body.level = v.level
        if (v.deliveryMode !== initial.deliveryMode) body.deliveryMode = v.deliveryMode
        if (oneLine(v.instructorName) !== oneLine(initial.instructorName)) body.instructorName = oneLine(v.instructorName) || null
        if (oneLine(v.language) !== oneLine(initial.language)) body.language = oneLine(v.language) || null
        if (!sameList(v.keywords, initial.keywords)) body.keywords = normalizeTags(v.keywords)
        if (v.enrollmentOpen !== initial.enrollmentOpen) body.enrollmentOpen = v.enrollmentOpen
        if (Object.keys(body).length === 0) { onClose(); return }
        const saved = await updateCourse(course.id, body)
        notify.success('Course Updated', course.name)
        onSaved(saved, false)
      }
      onClose()
    } catch (e) {
      if (e instanceof ApiError && e.status === 409 && !course) form.setFields([{ name: 'code', errors: [e.message] }])
      else if (!notify.fieldErrors(form, e)) notify.error(e)
      if (isNotFound(e)) { onStale?.(); onClose() }
    } finally {
      setBusy(false)
    }
  }

  const L = FieldLabel
  return (
    <BrandModal
      open={open}
      title={course ? 'Edit Course' : 'Create New Course'}
      subtitle={course ? `${course.code} · manual content course` : 'Author a manually-built course for the catalog'}
      icon={<BookOpen size={20} />}
      footer={null}
      width={1200}
      className="cf-modal"
      onCancel={busy ? undefined : onClose}
      destroyOnHidden
    >
      <Form<Values> form={form} layout="vertical" requiredMark={false} validateTrigger="onBlur" onValuesChange={recheck} initialValues={initial} onFinish={() => void submit()} onFinishFailed={() => { setSubmitted(true); showFirstError() }}>
        <StepNav steps={steps} />
        <div className="cf-layout">
        <div className="cf-sections">
          <FormSection id="basics" icon={<FileText size={18} />} title="Basic Details" note="The name, code and category learners see first">
            <div className="row g-3">
              <div className="col-md-6">
                <Form.Item name="name" label={<L label="Title" required />} rules={[{ validator: (_, v: string) => reject(validateTitle(v ?? '')) }]}>
                  <Input maxLength={TITLE_MAX} placeholder="Enter course title" />
                </Form.Item>
              </div>
              <div className="col-md-6">
                <Form.Item
                  name="code"
                  label={<L label="Course Code" required={!course} hint={course ? "Code can't be changed after creation." : `Use capital letters, numbers, - and _ (e.g. REACT101, CS_01). Up to ${CODE_MAX} characters.`} />}
                  getValueFromEvent={(e) => normalizeCode(e.target.value)}
                  rules={[{ validator: (_, v: string) => reject(course ? null : validateCode(v ?? '')) }]}
                >
                  <Input disabled={!!course} maxLength={CODE_MAX} placeholder="e.g. REACT101" />
                </Form.Item>
              </div>
            </div>
            <Form.Item name="category" label={<L label="Category" required />} rules={[{ validator: (_, v: string) => reject(validateCategory(v, categories)) }]}>
              <Select aria-label="Category" placeholder="Select category" options={categories.map((c) => ({ value: c, label: c }))} />
            </Form.Item>
            <Form.Item name="description" label={<L label="Description" optional />}>
              <Input.TextArea rows={3} maxLength={DESCRIPTION_MAX + 200} placeholder="Enter what learners will take away from this course" />
            </Form.Item>
          </FormSection>

          <FormSection id="outcomes" icon={<ListChecks size={18} />} title="What You'll Learn" note="Outcomes shown as a checklist on the course card">
            <Form.Item
              name="learningOutcomes"
              label={<L label="Outcomes" optional hint={`Shown as a checklist on the course card. Up to ${OUTCOMES_MAX} outcomes, ${OUTCOME_MAX} characters each.`} />}
              rules={[{ validator: (_, v: string[]) => (Object.keys(validateOutcomes(v ?? [])).length ? Promise.reject(new Error('')) : Promise.resolve()) }]}
              help={null}
            >
              <OutcomesInput forceShow={submitted} />
            </Form.Item>
          </FormSection>

          <FormSection id="catalog" icon={<Compass size={18} />} title="Catalog Details" note="How learners find the course in the catalog">
            <div className="row g-3">
              <div className="col-md-6">
                <Form.Item name="level" label={<L label="Difficulty Level" required />} rules={[{ required: true, message: 'Please select a difficulty level.' }]} validateTrigger="onChange">
                  <Select aria-label="Difficulty Level" placeholder="Select level" options={levels.map((l) => ({ value: l, label: l }))} />
                </Form.Item>
              </div>
              <div className="col-md-6">
                <Form.Item name="deliveryMode" label={<L label="Delivery Mode" required />} rules={[{ required: true, message: 'Please select a delivery mode.' }]} validateTrigger="onChange">
                  <Select aria-label="Delivery Mode" placeholder="Select delivery mode" options={deliveryModes.map((d) => ({ value: d, label: d }))} />
                </Form.Item>
              </div>
              <div className="col-md-6">
                <Form.Item name="instructorName" label={<L label="Instructor Name" optional />} rules={[{ validator: (_, v: string) => reject(validateNameText(v ?? '', 'Instructor name', INSTRUCTOR_MAX)) }]}>
                  <Input maxLength={INSTRUCTOR_MAX} placeholder="e.g. Priya Sharma" />
                </Form.Item>
              </div>
              <div className="col-md-6">
                <Form.Item name="language" label={<L label="Language" optional />} rules={[{ validator: (_, v: string) => reject(validateNameText(v ?? '', 'Language', LANGUAGE_MAX)) }]}>
                  <AutoComplete
                    options={tagOptions(catalogOptions.languageOptions)}
                    filterOption={(input, option) => String(option?.value ?? '').toLowerCase().includes(input.toLowerCase())}
                  >
                    <Input aria-label="Language" maxLength={LANGUAGE_MAX} placeholder="e.g. English" />
                  </AutoComplete>
                </Form.Item>
              </div>
            </div>
            <Form.Item
              name="keywords"
              label={<L label="Keywords" optional hint={`Words learners may search for. Press Enter or type a comma after each one. Up to ${KEYWORDS_MAX}.`} />}
              rules={[{ validator: (_, v: string[]) => reject(validateTags(v ?? [], 'keyword', KEYWORD_MAX, KEYWORDS_MAX)) }]}
              validateTrigger="onChange"
            >
              <KeywordsInput />
            </Form.Item>
            <div className="cf-toggle">
              <Form.Item name="enrollmentOpen" valuePropName="checked" className="mb-0">
                <Checkbox>
                  <span className="fw-semibold" style={{ color: 'var(--shell-text-900)' }}>Open for Enrollment</span>
                  <span className="d-block" style={{ color: 'var(--shell-text-500)', fontSize: 12, fontWeight: 400 }}>When closed, no new batch can be scheduled for this course. Learners already enrolled keep it.</span>
                </Checkbox>
              </Form.Item>
            </div>
          </FormSection>

          <FormSection id="assessment" icon={<Award size={18} />} title="Assessment &amp; Certification" note="Quiz, duration and the certificate learners get">
            <div className="cf-toggle">
              <Form.Item name="includeAssessment" valuePropName="checked" className="mb-0">
                <Checkbox>
                  <span className="fw-semibold" style={{ color: 'var(--shell-text-900)' }}>Include an Assessment</span>
                  <span className="d-block" style={{ color: 'var(--shell-text-500)', fontSize: 12, fontWeight: 400 }}>Learners take a final quiz and must reach the pass score.</span>
                </Checkbox>
              </Form.Item>
              {includeAssessment && (
                <div className="row g-3 mt-1">
                  <div className="col-md-6">
                    <Form.Item name="passScore" className="mb-0" label={<L label="Pass Score (%)" required />} rules={[{ validator: (_, v: string) => reject(validatePassScore(v ?? '')) }]}>
                      <Input inputMode="numeric" maxLength={3} placeholder="e.g. 70" />
                    </Form.Item>
                  </div>
                  <div className="col-md-6">
                    <Form.Item
                      name="quizQuestionCount"
                      className="mb-0"
                      label={<L label="Quiz Questions" optional hint={course?.quizQuestionCount ? `This course has ${course.quizQuestionCount} questions` : undefined} />}
                      rules={[{ validator: (_, v: string) => reject(validateQuizCount(v ?? '', course?.quizQuestionCount)) }]}
                    >
                      <Input maxLength={20} placeholder="All questions" />
                    </Form.Item>
                  </div>
                </div>
              )}
            </div>
            <div className="row g-3">
              <div className="col-md-6">
                <Form.Item name="durationHours" label={<L label="Duration (Hours)" optional />} rules={[{ validator: (_, v: string) => reject(validateDuration(v ?? '')) }]}>
                  <Input inputMode="decimal" maxLength={7} placeholder="e.g. 1.5" />
                </Form.Item>
              </div>
              <div className="col-md-6">
                <Form.Item name="certValidMonths" label={<L label="Cert Validity (Months)" optional />} rules={[{ validator: (_, v: string) => reject(validateCertMonths(v ?? '')) }]}>
                  <Input inputMode="numeric" maxLength={String(CERT_MONTHS_MAX).length} placeholder="Never expires" />
                </Form.Item>
              </div>
            </div>
            <Form.Item
              name="certificateId"
              extra={templates.length === 0 ? <NoCertificates /> : undefined}
              label={<L label="Certificate Template" required hint="The certificate learners get when they complete the course" />}
              rules={[
                {
                  // a template must be chosen; a course may keep the one it already has (even if it is no longer listed)
                  validator: (_, v: string | undefined) =>
                    reject(
                      !v
                        ? (templates.length === 0 ? NO_CERTIFICATES : 'Select a certificate template')
                        : v !== initial.certificateId && !templates.some((o) => o.certificateId === v)
                          ? 'That template is not available. Please pick one from the list.'
                          : null,
                    ),
                },
              ]}
            >
              <Select
                aria-label="Certificate Template"
                // a pick-from-the-list field: no search box, so no text cursor blinks in the closed dropdown
                notFoundContent={<NoCertificates />}
                placeholder={course ? 'Current certificate' : 'Select a certificate template'}
                labelRender={({ value }) => templates.find((o) => o.certificateId === value)?.name ?? 'Current certificate'}
                options={templates.map((o) => ({ value: o.certificateId, label: o.name }))}
              />
            </Form.Item>
          </FormSection>

          <FormSection id="cover" icon={<ImagePlus size={18} />} title="Cover Image" note="The picture on the course card">
            <Form.Item
              name="coverImage"
              label={<L label="Upload Image" optional hint={course ? 'Leave blank to keep the current image.' : 'Without an upload, the course uses the default cover for its category.'} />}
            >
              <CoverInput currentUrl={absoluteUrl(course?.coverImageUrl)} category={category} onBusyChange={setUploading} onPreviewChange={setCoverPreview} />
            </Form.Item>
          </FormSection>
        </div>

        <CourseLivePreview
          name={now.name ?? ''}
          code={now.code ?? ''}
          category={now.category}
          level={now.level}
          deliveryMode={now.deliveryMode}
          description={now.description ?? ''}
          outcomes={now.learningOutcomes ?? []}
          keywords={now.keywords ?? []}
          durationHours={now.durationHours ?? ''}
          cover={coverPreview ?? absoluteUrl(course?.coverImageUrl) ?? (now.category ? defaultCoverUrl(now.category) : null)}
        />
        </div>

        <div className="cf-footer">
          <div className={`cf-progress${missing ? '' : ' is-complete'}`} role="status">
            <span className="cf-progress-bar" aria-hidden="true"><i style={{ width: `${((required.length - missing) / required.length) * 100}%` }} /></span>
            <span>{missing ? `${missing} required ${missing === 1 ? 'field' : 'fields'} left` : 'All required fields are filled'}</span>
          </div>
          <div className="cf-footer-actions">
            <Button onClick={onClose} disabled={busy}>Cancel</Button>
            <Button type="primary" htmlType="submit" loading={busy} disabled={busy || uploading}>
              {busy ? 'Saving…' : uploading ? 'Uploading…' : course ? 'Save Changes' : 'Create Course'}
            </Button>
          </div>
        </div>
      </Form>
    </BrandModal>
  )
}

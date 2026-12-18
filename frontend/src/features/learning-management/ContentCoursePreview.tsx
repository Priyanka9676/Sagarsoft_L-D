import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Alert, Button } from 'antd'
import { Award, BookOpen, Check, CheckCircle2, ChevronLeft, ChevronRight, Download, HelpCircle, Layers, Target, XCircle } from 'lucide-react'
import { ApiError } from '../../api/client'
import { getContentCertificateSample, getContentQuiz, previewCourseContent } from '../../api/learning'
import type { CertificateDetail, ContentQuizQuestion, CourseDetail } from '../../api/types'
import { Badge } from '../../components/ui/Badge'
import { BrandModal } from '../../components/ui/BrandModal'
import { env } from '../../config/env'
import { useQuery } from '../../hooks/useQuery'
import { useTemplateName } from './content/useTemplateName'
import { durationLabel } from '../../utils/duration'
import { CertificatePaper } from '../self-service/CertificatePaper'
import { useCertificateDownload } from '../self-service/useCertificateDownload'
import { DESIGN_NAME } from './content/CourseCertificate'
import { ModuleBody } from './content/ModuleBody'
import { courseCoverUrl, moduleKindLabel, moduleTypeIcon } from './content/courseCover'
import { KeywordTags } from './content/KeywordTags'

type Module = NonNullable<CourseDetail['modules']>[number]
type Selection = { type: 'overview' } | { type: 'module'; id: number } | { type: 'quiz' } | { type: 'certificate' }

const OUTLINE_KEY = 'kanvas.coursePreview.outlineCollapsed'

/** A course shows a final assessment only when it has one; a pass score alone does not count. */
export function hasFinalAssessment(c: Pick<CourseDetail, 'hasFinalAssessment' | 'passScore'>): boolean {
  return c.hasFinalAssessment ?? c.passScore != null
}

const isScormModule = (m: Module) => m.hasScorm || m.type === 'scorm' || !!m.scormPackageId

/**
 * A module's content, the way a learner sees it. SCORM plays inline through the preview endpoint (content.view
 * privilege, no enrollment, nothing recorded); every other type shows its authored content and file.
 */
function ModuleStage({ course, module }: { course: CourseDetail; module: Module }) {
  const scorm = isScormModule(module)
  const [playerUrl, setPlayerUrl] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  // Bumped on every launch: a response that is no longer the latest is dropped.
  const seqRef = useRef(0)

  const play = async () => {
    const seq = ++seqRef.current
    setLoading(true)
    setError('')
    try {
      const r = await previewCourseContent(course.id, module.id)
      if (seq !== seqRef.current) return
      setPlayerUrl(r.playerUrl.startsWith('/') ? `${env.apiBaseUrl}${r.playerUrl}` : r.playerUrl)
    } catch (e) {
      if (seq !== seqRef.current) return
      setError(
        e instanceof ApiError && (e.status === 404 || e.status === 405)
          ? 'Content preview is not available for this module.'
          : e instanceof ApiError && e.status === 403
            ? 'You do not have permission to preview this content.'
            : e instanceof Error ? e.message : 'The preview could not be started.',
      )
    } finally {
      if (seq === seqRef.current) setLoading(false)
    }
  }
  useEffect(() => {
    if (scorm) void play()
    return () => { seqRef.current += 1 }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [module.id, scorm])

  if (scorm) {
    if (playerUrl) {
      return (
        <iframe
          title={`${module.title} preview`}
          src={playerUrl}
          className="player-frame"
          allow="fullscreen"
          allowFullScreen
          // SCORM needs scripts; the player is served from the API origin, so allow-same-origin gives the framed
          // content its own origin, never ours.
          // eslint-disable-next-line react/iframe-missing-sandbox
          sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-downloads"
          referrerPolicy="no-referrer"
        />
      )
    }
    if (error) return <div><Alert type="warning" showIcon message={error} action={<Button size="small" loading={loading} onClick={play}>Retry</Button>} /></div>
    return <p className="small mb-0" style={{ color: 'var(--shell-text-400)' }}>{loading ? 'Starting preview…' : 'No SCORM package attached yet.'}</p>
  }

  return <ModuleBody module={module} />
}

/** One quiz question with its options (correct ones in green) and explanation. */
function QuestionCard({ q, number }: { q: ContentQuizQuestion; number: number }) {
  const correct = q.correctIndices?.length ? q.correctIndices : [q.correctIndex]
  return (
    <div className="rounded-3 p-3" style={{ border: '1.5px solid var(--shell-line-100)', background: 'var(--shell-tint-50)' }}>
      <div className="d-flex flex-wrap align-items-center gap-2 mb-2">
        <span className="cp-q-number">Q{number}</span>
        <Badge tone="green">{q.type}</Badge>
        <Badge tone="purple">{q.category}</Badge>
        <span className="small ms-auto" style={{ color: 'var(--shell-text-400)' }}>{q.marks} mk{q.marks === 1 ? '' : 's'}</span>
      </div>
      <p className="fw-semibold mb-2" style={{ color: 'var(--shell-text-900)' }}>{q.text}</p>
      <div className="d-flex flex-column gap-1">
        {q.options.map((opt, i) => (
          <div key={i} className="d-flex align-items-center gap-2 small" style={{ color: correct.includes(i) ? 'var(--tone-16a34a)' : 'var(--shell-text-500)' }}>
            {correct.includes(i) ? <CheckCircle2 size={14} className="flex-shrink-0" aria-label="Correct Answer" /> : <XCircle size={14} className="flex-shrink-0 opacity-25" aria-hidden="true" />}
            {opt}
          </div>
        ))}
      </div>
      {q.explanation && <p className="mt-2 mb-0 small fst-italic" style={{ color: 'var(--shell-text-400)' }}>{q.explanation}</p>}
    </div>
  )
}

/** One row of the outline: an icon tile, the title, and a small meta line. */
function OutlineItem({ active, marker, tone, title, meta, onClick, collapsed }: {
  active: boolean; marker: ReactNode; tone: string; title: string; meta?: ReactNode; onClick: () => void; collapsed?: boolean
}) {
  return (
    <button type="button" onClick={onClick} title={collapsed ? title : undefined} aria-label={title} aria-current={active ? 'step' : undefined} className={`cp-item${active ? ' is-active' : ''}`}>
      <span className={`cp-item-marker tone-${tone}`}>{marker}</span>
      <span className="cp-item-text">
        <span className="cp-item-title">{title}</span>
        {meta && <span className="cp-item-meta">{meta}</span>}
      </span>
    </button>
  )
}

/**
 * One full walkthrough of a course, the platform's course preview: a fixed outline on the left (overview, every
 * module, the quiz, the certificate) and the selected step filling the rest of the screen. A SCORM module plays inline
 * and stretches to the whole pane. Quiz questions are shown for review (correct answers marked) and the certificate is
 * a sample drawn by the server. Nothing here records progress.
 */
export function ContentCoursePreview({ course, onClose }: { course: CourseDetail | null; onClose: () => void }) {
  const templateName = useTemplateName(course)
  const modules: Module[] = [...(course?.modules ?? [])].sort((a, b) => a.order - b.order)
  const [selected, setSelected] = useState<Selection>({ type: 'overview' })
  const [failedCover, setFailedCover] = useState<string | null>(null)
  // The outline collapses to a slim strip to give the content - SCORM especially - the full width.
  const [outlineCollapsed, setOutlineCollapsed] = useState(() => {
    try { return localStorage.getItem(OUTLINE_KEY) === '1' } catch { return false }
  })
  const toggleOutline = () =>
    setOutlineCollapsed((v) => {
      try { localStorage.setItem(OUTLINE_KEY, v ? '0' : '1') } catch { /* storage blocked - the toggle still works for this visit */ }
      return !v
    })

  const courseId = course?.id
  const hasQuiz = !!course && hasFinalAssessment(course)
  const quiz = useQuery<ContentQuizQuestion[]>(
    (s) => (courseId != null ? getContentQuiz(courseId, s) : Promise.resolve([])),
    `content-quiz-${courseId ?? 'none'}`,
    courseId != null && hasQuiz,
  )

  // The certificate is drawn on screen from the course's template (a sample learner; nothing is issued); its PDF
  // download is that same drawing.
  const showCert = courseId != null && selected.type === 'certificate'
  const sample = useQuery<CertificateDetail>(
    (s) => getContentCertificateSample(courseId as number, s),
    `content-certificate-sample-${courseId ?? 'none'}`,
    showCert,
  )
  // The sample as the PDF a learner downloads.
  const { pageRef: certPageRef, downloading, download } = useCertificateDownload()
  const downloadSample = () => void download(`certificate-sample-${course?.code ?? courseId}.pdf`)

  const selectionKey = (sel: Selection) => (sel.type === 'module' ? `module-${sel.id}` : sel.type)
  // The outline's order as a flat list, so Previous / Next walk it the way a learner would.
  const steps: { selection: Selection; label: string }[] = [
    { selection: { type: 'overview' }, label: 'Overview' },
    ...modules.map((m) => ({ selection: { type: 'module' as const, id: m.id }, label: m.title })),
    ...(hasQuiz ? [{ selection: { type: 'quiz' as const }, label: 'Final Quiz' }] : []),
    { selection: { type: 'certificate' }, label: 'Certificate' },
  ]
  const currentIndex = Math.max(0, steps.findIndex((st) => selectionKey(st.selection) === selectionKey(selected)))
  const previousStep = currentIndex > 0 ? steps[currentIndex - 1] : null
  const nextStep = currentIndex < steps.length - 1 ? steps[currentIndex + 1] : null

  useEffect(() => {
    if (!course) return
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null
      if (el?.closest('input, textarea, select, [contenteditable="true"]')) return
      if (e.key === 'ArrowRight' && nextStep) setSelected(nextStep.selection)
      else if (e.key === 'ArrowLeft' && previousStep) setSelected(previousStep.selection)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [course, nextStep, previousStep])

  if (!course) return null

  const currentModule = selected.type === 'module' ? modules.find((m) => m.id === selected.id) : undefined
  const questions = quiz.data ?? []
  const questionCount = quiz.data ? questions.length : course.quizQuestionCount ?? 0
  const questionsLabel = `${questionCount} question${questionCount === 1 ? '' : 's'}`
  const fillsPane = !!currentModule && isScormModule(currentModule)
  const outcomes = (course.learningOutcomes ?? []).filter(Boolean)
  const cover = courseCoverUrl(course, failedCover)

  let head: { eyebrow: string; title: string; badges?: ReactNode }
  if (selected.type === 'overview') head = { eyebrow: 'Overview', title: 'About this course' }
  else if (currentModule)
    head = {
      eyebrow: `Module ${modules.indexOf(currentModule) + 1} of ${modules.length}`,
      title: currentModule.title,
      badges: (
        <>
          <Badge tone="purple">{moduleKindLabel(currentModule)}</Badge>
          {currentModule.duration ? <span className="cp-head-meta">{durationLabel(currentModule.duration)}</span> : null}
        </>
      ),
    }
  else if (selected.type === 'quiz')
    head = {
      eyebrow: 'Assessment',
      title: 'Final Certification Quiz',
      badges: (
        <>
          <Badge tone="purple">{questionsLabel}</Badge>
          <span className="cp-head-meta"><Target size={13} aria-hidden="true" /> Pass score {course.passScore}%</span>
        </>
      ),
    }
  else
    head = {
      eyebrow: 'Completion',
      title: 'Certificate',
      badges: (
        <>
          <Badge tone="green">Sample</Badge>
          {sample.data && <Badge tone="purple">{DESIGN_NAME[sample.data.layout ?? 'classic']} design</Badge>}
        </>
      ),
    }

  const stats = [
    { icon: BookOpen, label: 'Modules', value: String(modules.length) },
    { icon: HelpCircle, label: 'Quiz Questions', value: String(questionCount) },
    { icon: Target, label: 'Pass Score', value: `${course.passScore}%` },
    { icon: Award, label: 'Certificate', value: course.certValidMonths ? `${course.certValidMonths} months` : 'No expiry' },
  ]

  return (
    <BrandModal
      open
      destroyOnHidden
      footer={null}
      onCancel={onClose}
      width="96vw"
      title={course.name}
      subtitle="Course preview · modules, quiz and certificate in the order a learner meets them"
      icon={<Layers size={20} />}
      styles={{ body: { padding: 24, maxHeight: 'calc(100vh - 100px)', overflowY: 'auto' } }}
    >
      <div className={`cp-shell${outlineCollapsed ? ' is-collapsed' : ''}`}>
        <aside className="cp-outline">
          <button
            type="button"
            className={`cp-outline-toggle${outlineCollapsed ? ' is-collapsed' : ''}`}
            onClick={toggleOutline}
            aria-label={outlineCollapsed ? 'Expand Course Outline' : 'Collapse Course Outline'}
            aria-expanded={!outlineCollapsed}
          >
            <ChevronLeft size={13} strokeWidth={3} />
          </button>

          {!outlineCollapsed && (
            <div className="cp-outline-head">
              <span className="cp-outline-heading">Course Content</span>
              <span className="cp-outline-sub">{modules.length} module{modules.length === 1 ? '' : 's'} · {questionsLabel}</span>
            </div>
          )}

          <nav className="cp-outline-list" aria-label="Course Outline">
            <OutlineItem collapsed={outlineCollapsed} active={selected.type === 'overview'} marker={<BookOpen size={15} />} tone="overview" title="Overview" meta="About this course" onClick={() => setSelected({ type: 'overview' })} />

            <p className="cp-section">Modules <span className="cp-section-count">{modules.length} {modules.length === 1 ? 'module' : 'modules'}</span></p>
            {modules.map((m, i) => {
              const Icon = moduleTypeIcon(m.type)
              return (
                <OutlineItem
                  collapsed={outlineCollapsed}
                  key={m.id}
                  active={selected.type === 'module' && selected.id === m.id}
                  marker={<Icon size={15} />}
                  tone={m.type}
                  title={m.title}
                  meta={`Module ${i + 1} · ${moduleKindLabel(m)}${m.status === 'Inactive' ? ' · Inactive' : ''}`}
                  onClick={() => setSelected({ type: 'module', id: m.id })}
                />
              )
            })}
            {modules.length === 0 && <p className="cp-empty-note">No modules yet.</p>}

            {hasQuiz && (
              <>
                <p className="cp-section">Assessment</p>
                <OutlineItem collapsed={outlineCollapsed} active={selected.type === 'quiz'} marker={<HelpCircle size={15} />} tone="quiz" title="Final Certification Quiz" meta={`${questionsLabel} · pass ${course.passScore}%`} onClick={() => setSelected({ type: 'quiz' })} />
              </>
            )}

            <p className="cp-section">Completion</p>
            <OutlineItem collapsed={outlineCollapsed} active={selected.type === 'certificate'} marker={<Award size={15} />} tone="certificate" title="Certificate" meta={course.certValidMonths ? `Valid ${course.certValidMonths} months` : 'No expiry'} onClick={() => setSelected({ type: 'certificate' })} />
          </nav>
        </aside>

        <section className="cp-main">
          <header className="cp-head">
            <div className="min-w-0">
              <span className="cp-eyebrow">{head.eyebrow}</span>
              <div className="d-flex flex-wrap align-items-center gap-2">
                <h2 className="cp-title">{head.title}</h2>
                {head.badges}
              </div>
            </div>
            <div className="cp-tracker" aria-label={`Step ${currentIndex + 1} of ${steps.length}`}>
              {steps.map((st, i) => (
                <button
                  key={selectionKey(st.selection)}
                  type="button"
                  title={st.label}
                  aria-label={st.label}
                  className={`cp-tracker-seg${i < currentIndex ? ' is-past' : i === currentIndex ? ' is-current' : ''}`}
                  onClick={() => setSelected(st.selection)}
                />
              ))}
            </div>
          </header>

          <div className={`cp-body${fillsPane ? ' is-fill' : ''}`}>
            {selected.type === 'overview' && (
              <div className="d-flex flex-column gap-4">
                <div className="cp-hero">
                  <img src={cover} alt="" onError={() => setFailedCover(cover)} />
                  <div className="cp-hero-text">
                    <h3>{course.name}</h3>
                    <div className="d-flex flex-wrap gap-2">
                      <Badge tone="slate">{course.code}</Badge>
                      <Badge tone="purple">{course.category}</Badge>
                      {course.level && <Badge tone="blue">{course.level}</Badge>}
                    </div>
                    {course.description && <p>{course.description}</p>}
                    <KeywordTags keywords={course.keywords} />
                  </div>
                </div>

                <div className="cp-stats">
                  {stats.map(({ icon: Icon, label, value }) => (
                    <div key={label} className="cp-stat">
                      <Icon size={18} className="cp-stat-icon" aria-hidden="true" />
                      <span className="d-flex flex-column"><strong>{value}</strong><small>{label}</small></span>
                    </div>
                  ))}
                </div>

                <div className="cp-overview-grid">
                  {outcomes.length > 0 && (
                    <div className="cp-card">
                      <h4 className="cp-subtitle">What you&apos;ll learn</h4>
                      <ul className="cp-outcomes">
                        {outcomes.map((o, i) => <li key={i}><Check size={16} strokeWidth={2.5} aria-hidden="true" /><span>{o}</span></li>)}
                      </ul>
                    </div>
                  )}

                  <div className="cp-card">
                    <h4 className="cp-subtitle">Course Content <span className="cp-subtitle-meta">{modules.length} module{modules.length === 1 ? '' : 's'}</span></h4>
                    {modules.length === 0 ? (
                      <p className="cp-empty-note m-0">No modules yet.</p>
                    ) : (
                      <ul className="cp-contents">
                        {modules.map((m, i) => {
                          const Icon = moduleTypeIcon(m.type)
                          return (
                            <li key={m.id}>
                              <button type="button" onClick={() => setSelected({ type: 'module', id: m.id })}>
                                <span className="cp-contents-num">{i + 1}</span>
                                <span className="cp-contents-title">{m.title}</span>
                                <span className="cp-contents-type"><Icon size={13} aria-hidden="true" /> {moduleKindLabel(m)}</span>
                              </button>
                            </li>
                          )
                        })}
                      </ul>
                    )}
                  </div>
                </div>
              </div>
            )}

            {currentModule && <ModuleStage key={currentModule.id} course={course} module={currentModule} />}

            {selected.type === 'quiz' &&
              (quiz.loading && !quiz.data ? (
                <p className="small mb-0" style={{ color: 'var(--shell-text-400)' }}>Loading questions…</p>
              ) : quiz.error && !quiz.data ? (
                <Alert type="warning" showIcon message="The quiz questions could not be loaded." />
              ) : questions.length === 0 ? (
                <p className="small mb-0" style={{ color: 'var(--shell-text-400)' }}>No quiz questions yet - add some in the Quiz Questions tab.</p>
              ) : (
                <div className="d-flex flex-column gap-2">
                  {questions.map((q, i) => <QuestionCard key={q.id} q={q} number={i + 1} />)}
                </div>
              ))}

            {selected.type === 'certificate' && (
              <div className="cp-cert">
                {sample.data ? (
                  <>
                    <div className="cert-desk">
                      <CertificatePaper cert={sample.data} label={`Sample certificate for ${course.name}`} pageRef={certPageRef} />
                    </div>
                    <div className="cp-cert-foot">
                      <span className="cp-cert-note">
                        <Award size={15} aria-hidden="true" />
                        <span>
                          <strong>{templateName}</strong>
                          {' · '}
                          {course.certValidMonths ? `valid ${course.certValidMonths} months` : 'no expiry'} · a sample learner and score, nothing is issued
                        </span>
                      </span>
                      <Button icon={<Download size={14} />} loading={downloading} onClick={downloadSample}>Download Sample PDF</Button>
                    </div>
                  </>
                ) : sample.error ? (
                  <Alert type="warning" showIcon message="The certificate preview could not be loaded." />
                ) : (
                  <p className="small" style={{ color: 'var(--shell-text-400)' }}>Loading certificate…</p>
                )}
              </div>
            )}
          </div>

          <footer className="cp-foot">
            <Button disabled={!previousStep} icon={<ChevronLeft size={14} />} onClick={() => previousStep && setSelected(previousStep.selection)}>Previous</Button>
            <span className="cp-step">Step {currentIndex + 1} of {steps.length}</span>
            {nextStep ? (
              <Button type="primary" iconPosition="end" icon={<ChevronRight size={14} />} onClick={() => setSelected(nextStep.selection)}>
                <span className="cp-next-label">Next: {nextStep.label}</span>
              </Button>
            ) : (
              <Button type="primary" icon={<CheckCircle2 size={14} />} onClick={onClose}>Finish Preview</Button>
            )}
          </footer>
        </section>
      </div>
    </BrandModal>
  )
}

/** "View module" on the Modules tab: one module the way a learner sees it, in a popup the size of the module form. */
export function ContentModulePreview({ course, module, onClose }: { course: CourseDetail; module: Module | null; onClose: () => void }) {
  if (!module) return null
  const scorm = isScormModule(module)
  return (
    <BrandModal open destroyOnHidden footer={null} onCancel={onClose} title={module.title} subtitle={`${course.name} · module ${module.order}`}>
      <div className="d-flex flex-column" style={{ minHeight: 'min(678px, calc(100vh - 240px))' }}>
        <div className="d-flex align-items-center gap-2 mb-3">
          <Badge tone="purple">{module.type}</Badge>
          {module.type === 'document' && moduleKindLabel(module) !== 'Document' && <Badge tone="slate">{moduleKindLabel(module).replace(' document', '')}</Badge>}
          <Badge>{module.status ?? 'Active'}</Badge>
          {module.duration ? <span className="small text-secondary">{durationLabel(module.duration)}</span> : null}
        </div>
        <div className={`module-preview-body${scorm ? ' d-flex flex-column flex-grow-1' : ''}`} style={scorm ? { minHeight: 480 } : undefined}>
          <ModuleStage course={course} module={module} />
        </div>
      </div>
    </BrandModal>
  )
}

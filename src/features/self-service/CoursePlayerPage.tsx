import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Alert, Button, Card, Result, Tabs, Tag, Tooltip } from 'antd'
import dayjs from 'dayjs'
import { ArrowLeft, Award, Check, ChevronLeft, ChevronRight, Circle, Clock, Eye, List, Lock, Maximize2, MessageSquare, RefreshCw, Trophy, X } from 'lucide-react'
import { ApiError } from '../../api/client'
import type { CourseDetail, EnrollmentStatus, ModuleContent, ModuleProgressResult, ModuleStatus, ProgressData } from '../../api/types'
import { getCourse, getEnrollment } from '../../api/learning'
import { getModuleContent, getProgress, launchCourse, saveModulePositionOnExit, saveModuleProgress } from '../../api/self'
import { env } from '../../config/env'
import { useAuth } from '../../auth/AuthContext'
import { P } from '../../auth/privileges'
import { ErrorBlock, LoadingBlock } from '../../components/ui/State'
import { TenantLoader } from '../../components/ui/TenantLoader'
import { useNotify } from '../../hooks/useNotify'
import { useQuery } from '../../hooks/useQuery'
import { durationLabel } from '../../utils/duration'
import { CertificateModal } from './CertificateModal'
import { coursePath, courseOutlinePath, feedbackPath, learningTabPath, parseLearningTab } from './learningTabs'
import type { LearningArrival } from './MyLearningPage'
import { ModuleViewer } from './ModuleViewer'
import { QuizPanel } from './QuizPanel'

const SCORM_DONE = ['completed', 'passed']

type CourseModule = CourseDetail['modules'][number]

/**
 * The module the learner is in: the one the saved position (lessonLocation) points at, matched by module id,
 * then by order, then by 1-based list position. No saved position (or no match) means the first module.
 */
export function currentModuleIndex(modules: CourseModule[], lessonLocation?: string | null): number {
  const loc = (lessonLocation ?? '').trim()
  if (!loc || modules.length === 0) return 0
  const byId = modules.findIndex((m) => String(m.id) === loc)
  if (byId >= 0) return byId
  const byOrder = modules.findIndex((m) => String(m.order) === loc)
  if (byOrder >= 0) return byOrder
  const n = Number(loc)
  return Number.isInteger(n) && n >= 1 && n <= modules.length ? n - 1 : 0
}

/**
 * The course player. `fullScreen` is the immersive view Start / Continue course lands on: it covers the whole app (menu
 * and top bar included) and moves with Prev / Complete / Next; closing it returns to the outline view of the same course.
 * A completed course opens read-only (Prev / Next, nothing recorded) until the batch end date; the server enforces both.
 */
export default function CoursePlayerPage({ fullScreen = false }: { fullScreen?: boolean }) {
  const { enrollmentId } = useParams()
  const id = Number(enrollmentId)
  const { has } = useAuth()
  const notify = useNotify()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  /** the My Learning tab the learner came from, so Back (and the assessment redirects) land on it again */
  const fromTab = parseLearningTab(params.get('from'))
  const enrollment = useQuery((s) => getEnrollment(id, s), `enrollment-${id}`)
  const courseId = enrollment.data?.courseId
  const course = useQuery<CourseDetail | null>((s) => (courseId ? getCourse(courseId, s) : Promise.resolve(null)), `course-${courseId ?? 'none'}`, courseId != null)
  const savedProgress = useQuery<ProgressData | null>((s) => getProgress(id, s).catch((err) => { if (s.aborted) throw err; return null }), `progress-${id}`, courseId != null)
  const [playerUrl, setPlayerUrl] = useState<string | null>(null)
  const [launching, setLaunching] = useState(false)
  const [launchError, setLaunchError] = useState<string | null>(null)
  const [progressPct, setProgressPct] = useState<number | null>(null)
  const [progressStatus, setProgressStatus] = useState<EnrollmentStatus | null>(null)
  const [lessonStatus, setLessonStatus] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [moduleStatus, setModuleStatus] = useState<Record<number, ModuleStatus>>({})
  /** SCORM modules the player reported as finished in this session (the server re-checks on Complete) */
  const [scormFinished, setScormFinished] = useState<Record<number, boolean>>({})
  /** latest quiz verdict per SCORM module, from the progress response (overrides the one loaded with the page) */
  const [scormPassedLive, setScormPassedLive] = useState<Record<number, boolean | null>>({})
  const lastVerdictFetch = useRef(0)
  /** module the open SCORM player was launched for */
  const launchedModuleRef = useRef<number | null>(null)
  /** module an automatic launch was already issued for (a ref, so StrictMode's double effect cannot launch twice) */
  const autoLaunchedRef = useRef<number | null>(null)
  const [saving, setSaving] = useState(false)
  const [forbidden, setForbidden] = useState(false)
  const location = useLocation()
  // The final assessment only opens in the normal view; the full-screen view hands over to it with `openQuiz`.
  const openQuiz = !!(location.state as { openQuiz?: boolean } | null)?.openQuiz
  const [tab, setTabState] = useState(openQuiz ? 'quiz' : 'course')
  /** antd hides the leaving tab panel with aria-hidden: focus left inside it (a clicked button, the panel itself) must go first. */
  const setTab = (key: string) => {
    const active = document.activeElement
    if (active instanceof HTMLElement && active.closest('[role="tabpanel"]')) active.blur()
    setTabState(key)
  }
  // Router keeps this page mounted between /learn and the normal view, so the hand-over arrives as a location change.
  const [seenLocation, setSeenLocation] = useState(location.key)
  if (seenLocation !== location.key) {
    setSeenLocation(location.key)
    if (openQuiz) setTab('quiz')
  }
  const [previewId, setPreviewId] = useState<number | null>(null)
  const frameRef = useRef<HTMLIFrameElement>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  /** modules whose `start` was already sent (a ref, so StrictMode's double effect cannot send it twice) */
  const startedRef = useRef(new Set<number>())
  /** last video position sent per module; also marks "metadata loaded" so 0 never overwrites a saved position */
  const lastSavedPos = useRef<Record<number, number>>({})

  const e = enrollment.data
  const modules = [...(course.data?.modules ?? [])].sort((a, b) => a.order - b.order)
  const progressModules = savedProgress.data?.courseModules
  // A SCORM module whose own quiz is failed cannot be completed when the course has no pass score of its own
  // (assessmentRequired false). With a course pass score (assessmentRequired true) the quiz never blocks Complete.
  const quizBlocks = (m: CourseModule) => {
    const verdict = m.id in scormPassedLive ? scormPassedLive[m.id] : progressModules?.find((x) => x.moduleId === m.id)?.scormPassed
    return e?.assessmentRequired === false && verdict === false
  }
  const scormCanComplete = (m: CourseModule) => !!scormFinished[m.id] && !quizBlocks(m)
  const resumeIdx = savedProgress.data?.resumeModuleId != null ? modules.findIndex((m) => m.id === savedProgress.data?.resumeModuleId) : -1
  const selectedIdx = selectedId != null ? modules.findIndex((m) => m.id === selectedId) : -1
  // resumeModuleId from the server decides where to resume; the lessonLocation guess is only the fallback for
  // courses/backends without module progress (SCORM-only flow).
  const activeIdx = selectedIdx >= 0 ? selectedIdx : resumeIdx >= 0 ? resumeIdx : currentModuleIndex(modules, savedProgress.data?.lessonLocation)
  const activeModule: CourseModule | undefined = modules[activeIdx]
  const isScorm = (m: CourseModule) => m.type === 'scorm'
  const statusOf = (m: CourseModule): ModuleStatus =>
    moduleStatus[m.id] ?? progressModules?.find((p) => p.moduleId === m.id)?.status ?? 'not_started'
  const ready = course.data != null && !savedProgress.loading
  /** a completed course is only read again: nothing here may be recorded, and it closes after the batch end date */
  const reviewing = e?.status === 'completed' || progressStatus === 'completed'
  const reviewClosed = e?.status === 'completed' && e.canReview === false
  const blocked = !!e && ((e.isExpired && e.status !== 'completed') || forbidden || reviewClosed)
  const needsContent = ready && !blocked && !!activeModule && !isScorm(activeModule)
  const content = useQuery<ModuleContent | null>(
    (s) => (needsContent && activeModule ? getModuleContent(id, activeModule.id, s) : Promise.resolve(null)),
    `module-${id}-${needsContent ? activeModule?.id : 'none'}`,
    needsContent,
  )

  const applyProgress = (p: { progressPct?: number | null; status?: EnrollmentStatus | null; lessonStatus?: string | null }) => {
    if (p.lessonStatus) setLessonStatus(p.lessonStatus)
    if (p.progressPct != null) setProgressPct(p.progressPct)
    if (p.status) setProgressStatus(p.status)
  }
  /** Everything the UI needs comes from the response itself: no follow-up GET. */
  const applyModuleResult = (r: ModuleProgressResult) => {
    applyProgress({ progressPct: r.enrollment.progressPct, status: r.enrollment.status })
    setModuleStatus((s) => ({ ...s, [r.moduleId]: r.status }))
    if (r.enrollment.status === 'completed' && enrollment.data?.status !== 'completed') enrollment.refetch() // certificate id
  }
  const onModuleError = (err: unknown) => {
    if (err instanceof ApiError && err.status === 403) setForbidden(true)
    notify.error(err)
  }

  const refreshProgress = async () => {
    try {
      const p = await getProgress(id)
      applyProgress(p)
      // the server derives each SCORM module's status from its package, so a finished SCORM module shows up here
      if (p.courseModules?.length) {
        setModuleStatus((s) => ({ ...s, ...Object.fromEntries(p.courseModules!.map((m) => [m.moduleId, m.status])) }))
        setScormPassedLive((s) => ({ ...s, ...Object.fromEntries(p.courseModules!.filter((m) => m.scormPassed !== undefined).map((m) => [m.moduleId, m.scormPassed ?? null])) }))
      }
      if (p.status === 'completed' && enrollment.data?.status !== 'completed') enrollment.refetch() // picks up the certificate
    } catch { /* progress is informational */ }
  }

  /** Save the video position (event-driven only: pause, ended, module switch). Unchanged positions are skipped. */
  const savePosition = (m: CourseModule | undefined) => {
    const v = videoRef.current
    if (!m || m.type !== 'video' || !v || blocked || reviewing) return
    const pos = Math.floor(v.currentTime)
    if (!Number.isFinite(pos) || pos < 0 || lastSavedPos.current[m.id] === undefined || lastSavedPos.current[m.id] === pos) return
    lastSavedPos.current[m.id] = pos
    saveModuleProgress(id, m.id, { action: 'save', videoPositionSeconds: pos }).catch(() => undefined)
  }
  const selectModule = (m: CourseModule) => {
    if (m.id !== activeModule?.id) savePosition(activeModule)
    setSelectedId(m.id)
    setTab('course')
  }

  // A module is started once when it becomes active (completed modules are skipped; SCORM modules start like any
  // other). The ref guard keeps React StrictMode's double effect from sending it twice.
  useEffect(() => {
    const m = activeModule
    if (!ready || !m || blocked || reviewing || !enrollment.data) return
    if (statusOf(m) === 'completed' || startedRef.current.has(m.id)) return
    startedRef.current.add(m.id)
    saveModuleProgress(id, m.id, { action: 'start' }).then(applyModuleResult).catch(onModuleError)
  }, [ready, activeModule?.id, blocked, enrollment.data?.id]) // eslint-disable-line

  // Tab hidden or closing, or the page unmounted by in-app navigation: one keepalive save of the current video
  // position (sendBeacon cannot set the auth header). A layout effect, so on unmount the cleanup still sees the
  // <video> (React detaches child refs after the parent's layout cleanups, before passive ones).
  const live = useRef({ module: activeModule, blocked: blocked || reviewing })
  useEffect(() => { live.current = { module: activeModule, blocked: blocked || reviewing } })
  useLayoutEffect(() => {
    const flush = () => {
      const { module: m, blocked: b } = live.current
      const v = videoRef.current
      if (!m || m.type !== 'video' || b || !v || lastSavedPos.current[m.id] === undefined) return
      const pos = Math.floor(v.currentTime)
      if (!Number.isFinite(pos) || pos < 0 || lastSavedPos.current[m.id] === pos) return
      lastSavedPos.current[m.id] = pos
      saveModulePositionOnExit(id, m.id, pos)
    }
    const onHidden = () => { if (document.hidden) flush() }
    document.addEventListener('visibilitychange', onHidden)
    window.addEventListener('pagehide', flush)
    return () => {
      document.removeEventListener('visibilitychange', onHidden)
      window.removeEventListener('pagehide', flush)
      flush()
    }
  }, [id])

  // The player page (served from the API origin) relays the server's answer to each progress save as a
  // 'progress' message ({status, progressPct}), so the bar, the Start/Continue label and the unlock state update
  // with no request of our own: no polling and no GET per commit. Closing the player and the
  // "Refresh progress" button (outline view only) each make one explicit refresh.
  useEffect(() => {
    if (!playerUrl) return
    const playerOrigin = new URL(playerUrl, window.location.href).origin
    let certificateFetched = false
    const onMessage = (ev: MessageEvent) => {
      if (ev.origin !== playerOrigin || ev.source !== frameRef.current?.contentWindow) return
      const d = ev.data as {
        source?: string; type?: string; progress?: { progressPct?: number; status?: EnrollmentStatus } | null; data?: { lessonStatus?: string }
      } | null
      if (d?.source !== 'kanvas-scorm' || d.type !== 'progress' || !d.progress) return
      applyProgress({ ...d.progress, lessonStatus: d.data?.lessonStatus })
      const launched = launchedModuleRef.current
      if (launched != null && SCORM_DONE.includes((d.data?.lessonStatus ?? '').toLowerCase())) {
        setScormFinished((s) => (s[launched] ? s : { ...s, [launched]: true }))
        // the player message has no quiz verdict: fetch it (at most once every 2s) so a failed quiz keeps Complete off
        if (Date.now() - lastVerdictFetch.current > 2000) { lastVerdictFetch.current = Date.now(); void refreshProgress() }
      }
      if (d.progress.status === 'completed' && !certificateFetched) { certificateFetched = true; enrollment.refetch() } // certificate id
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [playerUrl]) // eslint-disable-line

  const launch = async () => {
    if (!e) return
    setLaunching(true)
    setLaunchError(null)
    launchedModuleRef.current = activeModule?.id ?? null
    try {
      const r = await launchCourse(e.courseId, { enrollmentId: e.id, moduleId: activeModule?.id })
      // The player URL may be relative to the API origin. No token is ever placed in it.
      setPlayerUrl(r.playerUrl.startsWith('/') ? `${env.apiBaseUrl}${r.playerUrl}` : r.playerUrl)
    } catch (err) {
      if (err instanceof ApiError && err.status === 403) setLaunchError('You cannot launch this course (it may have expired).')
      else setLaunchError(err instanceof Error ? err.message : 'The course could not be launched.')
    } finally {
      setLaunching(false)
    }
  }

  // A SCORM module opens by itself, like the admin preview: no intermediate Start/Continue screen. A different
  // module drops the previous player first; the ref keeps StrictMode's double effect to a single launch.
  useEffect(() => {
    if (launchedModuleRef.current !== (activeModule?.id ?? null)) { setPlayerUrl(null); setLaunchError(null); autoLaunchedRef.current = null }
  }, [activeModule?.id]) // eslint-disable-line
  useEffect(() => {
    const m = activeModule
    if (!ready || !m || blocked || !e || !isScorm(m) || playerUrl || autoLaunchedRef.current === m.id) return
    autoLaunchedRef.current = m.id
    void launch()
  }, [ready, activeModule?.id, blocked, e?.id, playerUrl]) // eslint-disable-line

  if (enrollment.loading && !e) return <LoadingBlock />
  if (enrollment.error && !e) return <ErrorBlock error={enrollment.error} onRetry={enrollment.refetch} />
  if (!e) return null
  // Without the course there is no module list to play: show the failure with a retry instead of loading forever.
  if (course.error && !course.data) return <ErrorBlock error={course.error} onRetry={course.refetch} />

  const pct = progressPct ?? e.progressPct
  const status = progressStatus ?? e.status
  const inProgress = status === 'in_progress'
  const completed = status === 'completed'
  const scormDone = SCORM_DONE.includes((lessonStatus ?? savedProgress.data?.lessonStatus ?? '').toLowerCase()) || pct >= 100
  // Final assessment: every module completed by the learner's Complete (SCORM modules too); with no module list the
  // old SCORM-status rule applies.
  const modulesDone = modules.length > 0 && modules.every((m) => statusOf(m) === 'completed')
  const finalUnlocked = inProgress && (modules.length > 0 ? modulesDone : scormDone)
  const hasFinal = course.data?.hasFinalAssessment ?? course.data?.passScore != null
  const isLast = activeIdx >= modules.length - 1
  const activeDone = !!activeModule && statusOf(activeModule) === 'completed'
  // The next module's content is still loading while the previous one is on screen (Complete & Next).
  const switching = !!activeModule && !isScorm(activeModule) && content.data != null && content.data.id !== activeModule.id && !content.error
  const completeModule = async () => {
    if (!activeModule || saving) return
    const v = videoRef.current
    const pos = activeModule.type === 'video' && v && lastSavedPos.current[activeModule.id] !== undefined ? Math.floor(v.currentTime) : undefined
    v?.pause() // the faded module must not keep playing while the next one loads
    setSaving(true)
    try {
      const r = await saveModuleProgress(id, activeModule.id, { action: 'complete', ...(pos != null && Number.isFinite(pos) ? { videoPositionSeconds: pos } : {}) })
      applyModuleResult(r)
      if (r.nextModuleId != null) setSelectedId(r.nextModuleId)
      else if (r.allModulesCompleted && r.enrollment.status === 'completed') {
        // No final assessment: finishing the last module finishes the course, so land on Completed with the
        // certificate popup open, exactly as a passed final assessment does.
        navigate(learningTabPath('completed'), { state: { passedEnrollmentId: id, certificateId: null } satisfies LearningArrival })
      } else if (r.allModulesCompleted && hasFinal) openFinal()
    } catch (err) {
      onModuleError(err)
    } finally {
      setSaving(false)
    }
  }
  /** Full screen is for modules only: the final assessment opens in the normal view of the same course. */
  const openFinal = () => (fullScreen ? navigate(courseOutlinePath(id, fromTab), { state: { openQuiz: true } }) : setTab('quiz'))
  /** The module's action buttons. `canComplete` is false for a SCORM module that is not finished yet. */
  const moduleActions = (canComplete: boolean) => (
    <>
      {reviewing ? (
        !isLast && <Button onClick={() => selectModule(modules[activeIdx + 1])}>Next</Button>
      ) : activeDone ? (
        <>
          <Tag color="green" className="m-0">Completed</Tag>
          {!isLast && <Button onClick={() => selectModule(modules[activeIdx + 1])}>Next</Button>}
          {isLast && hasFinal && finalUnlocked && !completed && <Button type="primary" onClick={openFinal}>Go to Final Assessment</Button>}
        </>
      ) : (
        <>
          {!canComplete && activeModule && isScorm(activeModule) && <span style={{ color: 'var(--shell-text-400)', fontSize: 12 }}>{quizBlocks(activeModule) ? 'Pass the quiz to continue.' : 'Finish the SCORM content to continue.'}</span>}
          <Button type="primary" loading={saving || switching} disabled={saving || !canComplete} onClick={completeModule}>{isLast ? 'Complete' : 'Complete & Next'}</Button>
        </>
      )}
    </>
  )
  const renderModuleBody = (m: CourseModule) => {
    if (content.error) return <Alert type="error" showIcon message={content.error.message} action={<Button size="small" onClick={content.refetch}>Retry</Button>} />
    if (!content.data) return <LoadingBlock />
    return (
      <div className={`module-stage${content.data.id !== m.id ? ' is-switching' : ''}`} aria-busy={content.data.id !== m.id}>
        <ModuleViewer
          fill
          content={content.data}
          videoRef={videoRef}
          onVideoPause={() => savePosition(m)}
          onVideoReady={(v) => {
            const pos = content.data?.videoPositionSeconds ?? progressModules?.find((p) => p.moduleId === m.id)?.videoPositionSeconds ?? 0
            if (pos > 0 && (!Number.isFinite(v.duration) || pos < v.duration)) v.currentTime = pos
            lastSavedPos.current[m.id] = Math.floor(v.currentTime)
          }}
        />
        {activeDone && isLast && !hasFinal && (
          <Alert className="mt-3" type="success" showIcon message="You have completed all modules." />
        )}
        {content.data.id !== m.id && <div className="module-stage-loader" role="status"><TenantLoader /></div>}
      </div>
    )
  }
  const certId = e.certificateId ?? null
  const courseView = (
    reviewClosed ? (
      <Result
        status="info"
        title="The preview period has ended"
        subTitle={`${e.endDate ? `This course could be previewed until ${dayjs(e.endDate).format('DD MMM YYYY')}. ` : ''}Your certificate is still available.`}
        extra={!fullScreen && certId != null && has(P.certificateViewOwn) && <Button type="primary" icon={<Award size={14} />} onClick={() => setPreviewId(certId)}>Preview Certificate</Button>}
      />
    ) : (e.isExpired || forbidden) && !completed ? (
      <Result status="warning" title="This course has expired" subTitle="Ask your administrator to enrol you again." />
    ) : (
      <Card className="player-card" style={{ borderRadius: 12 }}>
        {!fullScreen && (
          <div className="d-flex align-items-start justify-content-between gap-3 pb-3 mb-3" style={{ borderBottom: '1px solid var(--shell-line-100)' }}>
            <h2 className="fw-bold mb-0 min-w-0" style={{ fontSize: 20, color: 'var(--shell-primary)', overflowWrap: 'anywhere' }}>
              {activeModule ? `${activeModule.order}. ${activeModule.title}` : e.courseName}
            </h2>
            {activeModule?.duration ? <span className="d-inline-flex align-items-center gap-1 flex-shrink-0" style={{ color: 'var(--shell-text-400)', fontSize: 12 }}><Clock size={13} aria-hidden="true" /> {durationLabel(activeModule.duration)}</span> : null}
          </div>
        )}
        <div className="player-content">
        {activeModule && !isScorm(activeModule) ? (
          renderModuleBody(activeModule)
        ) : playerUrl ? (
          <>
            {!fullScreen && !reviewing && (
              <div className="d-flex justify-content-end gap-2 mb-2">
                <Button size="small" icon={<RefreshCw size={14} />} onClick={refreshProgress}>Refresh Progress</Button>
              </div>
            )}
            <iframe
              ref={frameRef}
              title={`${e.courseName} player`}
              src={playerUrl}
              className="player-frame"
              allow="fullscreen"
              allowFullScreen
              // SCORM needs scripts. The player is served from the API origin (a different origin from this app),
              // so allow-same-origin gives the framed content its own origin, never ours.
              // eslint-disable-next-line react/iframe-missing-sandbox
              sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-downloads"
              referrerPolicy="no-referrer"
            />
          </>
        ) : launchError ? (
          <Alert type="error" showIcon message={launchError} action={<Button size="small" loading={launching} onClick={launch}>Retry</Button>} />
        ) : (
          <p className="py-3 mb-0" role="status" style={{ color: 'var(--shell-text-400)' }}>Loading course...</p>
        )}
        </div>
        {/* normal view: Prev and Complete / Next stay at the bottom of this card body, so nothing is scrolled to */}
        {/* the footer stays while the next module's content loads (buttons off), so the card never collapses to a blank */}
        {!fullScreen && activeModule && (
          <div className="player-card-footer d-flex align-items-center justify-content-between gap-2 pt-3 mt-2" style={{ borderTop: '1px solid var(--shell-line-100)' }}>
            <Button icon={<ChevronLeft size={16} />} disabled={activeIdx <= 0} onClick={() => selectModule(modules[activeIdx - 1])}>Prev</Button>
            <div className="d-flex align-items-center gap-2">{moduleActions(isScorm(activeModule) ? scormCanComplete(activeModule) : content.data?.id === activeModule.id)}</div>
          </div>
        )}
      </Card>
    )
  )
  const quizView = (
    tab !== 'quiz' ? null : completed ? (
      <>
        <Alert type="success" showIcon message="You have already passed this course." />
        {/* The learner can look through the final assessment's questions with the correct answers (read-only). */}
        <div className="mt-3">
          <QuizPanel
            previewOnly
            enrollmentId={id}
            courseName={e.courseName}
            passScore={course.data?.passScore}
            onPassed={() => undefined}
            onBackToCourse={() => setTab('course')}
          />
        </div>
      </>
    ) : (
      <QuizPanel
        enrollmentId={id}
        courseName={e.courseName}
        passScore={course.data?.passScore}
        // Passed: the course is finished, so land on Completed with the certificate popup open.
        onPassed={(r) => navigate(learningTabPath('completed'), { state: { passedEnrollmentId: id, certificateId: r.certificateId ?? null } satisfies LearningArrival })}
        // Not passed: the panel shows the result (score, marks) with "Try again"; this only leaves it.
        onBackToCourse={() => setTab('course')}
      />
    )
  )

  if (fullScreen) {
    const expired = ((e.isExpired || forbidden) && !completed) || reviewClosed
    const canComplete = !!activeModule && (isScorm(activeModule) ? scormCanComplete(activeModule) : content.data?.id === activeModule.id)
    const toFinal = isLast && hasFinal && finalUnlocked && !completed
    // Until the course and the saved progress have arrived there is nothing true to show: no counts, no percentage, no buttons.
    return (
      <div className="player-fs" role="region" aria-label="Full Screen Course View">
        <header className="player-fs-top">
          <div className="min-w-0 flex-grow-1">
            <div className="player-fs-heading text-truncate">
              <span className="player-fs-title">{e.courseName}</span>
              {ready && activeModule && (
                <>
                  <span className="player-fs-sep" aria-hidden="true">&rsaquo;</span>
                  <h1 className="player-fs-module" title={activeModule.title}>{activeModule.title}</h1>
                </>
              )}
            </div>
            <div className="player-fs-sub" role={ready ? undefined : 'status'}>
              {!ready ? 'Loading…' : (
                <>
                  {modules.length ? `Module ${activeIdx + 1} of ${modules.length}` : ''}
                  {activeModule?.duration ? <span className="ms-2 d-inline-flex align-items-center gap-1"><Clock size={12} aria-hidden="true" /> {durationLabel(activeModule.duration)}</span> : null}
                </>
              )}
            </div>
          </div>
          {ready && (
            <div className="player-fs-progress" title="Overall Progress">
              <div className="overall-bar" role="progressbar" aria-label="Overall Progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)}>
                <div style={{ width: `${Math.min(100, Math.max(0, pct))}%` }} />
              </div>
              <span className="fw-bold" style={{ color: 'var(--shell-primary)', fontSize: 13 }}>{Math.round(pct)}%</span>
            </div>
          )}
          <Tooltip title="Close Full Screen Preview" placement="bottomRight">
            <Button className="player-fs-close" icon={<X size={16} strokeWidth={2.5} aria-hidden="true" />} aria-label="Close Full Screen Preview" onClick={() => navigate(courseOutlinePath(id, fromTab))}>Close</Button>
          </Tooltip>
        </header>
        <div className="player-fs-body">{!ready ? <LoadingBlock /> : courseView}</div>
        {!expired && (
          <footer className="player-fs-footer">
            {ready && (
              <>
                <Button icon={<ChevronLeft size={16} />} disabled={activeIdx <= 0} onClick={() => selectModule(modules[activeIdx - 1])}>Prev</Button>
                <div className="d-flex align-items-center gap-2">
                  {activeModule && isScorm(activeModule) && !canComplete && !activeDone && !reviewing && (
                    <span style={{ color: 'var(--shell-text-400)', fontSize: 12 }}>{quizBlocks(activeModule) ? 'Pass the quiz to continue.' : 'Finish the SCORM content to continue.'}</span>
                  )}
                  {/* one button: Complete & Next (Complete on the last module); once a module is completed, or the whole course, it is just Next */}
                  {reviewing ? (
                    !isLast && <Button type="primary" onClick={() => selectModule(modules[activeIdx + 1])}>Next <ChevronRight size={16} aria-hidden="true" /></Button>
                  ) : !activeDone ? (
                    <Button type="primary" loading={saving || switching} disabled={saving || !canComplete} onClick={completeModule}>{isLast ? 'Complete' : 'Complete & Next'}</Button>
                  ) : !isLast ? (
                    <Button type="primary" onClick={() => selectModule(modules[activeIdx + 1])}>Next <ChevronRight size={16} aria-hidden="true" /></Button>
                  ) : toFinal ? (
                    <Button type="primary" onClick={openFinal}>Go to Final Assessment</Button>
                  ) : null}
                </div>
              </>
            )}
          </footer>
        )}
      </div>
    )
  }

  return (
    <div className="player-page">
      <section className="player-hero flex-shrink-0">
        <div className="player-hero-top">
          <Link to={learningTabPath(fromTab)} className="player-hero-link"><span className="player-hero-back"><ArrowLeft size={14} aria-hidden="true" /></span> Back to My Learning</Link>
          <h1>{e.courseName}</h1>
          {completed && !reviewClosed && (
            <span className="player-hero-chip"><Eye size={13} aria-hidden="true" /> Preview Mode{e.endDate ? ` · until ${dayjs(e.endDate).format('DD MMM YYYY')}` : ''}</span>
          )}
          {/* full screen is for modules only: the final assessment is taken in the normal view */}
          {tab !== 'quiz' && <Link to={coursePath(id, fromTab)} className="player-hero-link is-outlined"><Maximize2 size={14} aria-hidden="true" /> Full Screen View</Link>}
        </div>
        <div className="player-hero-progress">
          <span className="player-hero-label">Overall Progress</span>
          <div className="player-hero-bar" role="progressbar" aria-label="Overall Progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)}>
            <div style={{ width: `${Math.min(100, Math.max(0, pct))}%` }} />
          </div>
          <span className="player-hero-pct">{Math.round(pct)}%</span>
        </div>
      </section>
      <div className="player-main">
        <div className="course-outline-col">
          <Card className="course-outline" style={{ borderRadius: 12 }} styles={{ body: { padding: 16 } }}>
            <div className="outline-head">
              <span className="outline-head-icon"><List size={17} aria-hidden="true" /></span>
              <div className="min-w-0">
                <div className="outline-head-title">Course Outline</div>
                {/* the module list arrives with the course: until then there is nothing to count, so no "0 modules" */}
                <div className="outline-head-sub" role={course.data ? undefined : 'status'}>
                  {course.data
                    ? `${modules.length} module${modules.length === 1 ? '' : 's'}${hasFinal ? ' + final assessment' : ''}`
                    : 'Loading course content…'}
                </div>
              </div>
            </div>
            <ol className="list-unstyled mb-0 outline-list" aria-label="Course Modules">
              {course.data && modules.map((m, i) => (
                <li key={m.id} className={statusOf(m) === 'completed' ? 'is-done' : undefined}>
                  <button
                    type="button"
                    className={`outline-row${i === activeIdx && tab === 'course' ? ' active' : ''}`}
                    aria-current={i === activeIdx ? 'step' : undefined}
                    onClick={() => selectModule(m)}
                  >
                    <span className={`outline-node${statusOf(m) === 'completed' ? ' is-done' : statusOf(m) === 'in_progress' ? ' is-current' : ''}`}>
                      {statusOf(m) === 'completed' ? <Check size={13} strokeWidth={3} aria-label="Completed" />
                        : statusOf(m) === 'in_progress' ? <Circle size={9} fill="currentColor" aria-label="In Progress" /> : null}
                    </span>
                    <span className="outline-text">
                      <span className="fw-semibold">{m.order}. {m.title}</span>
                      {m.duration ? <span className="outline-meta"><Clock size={12} aria-hidden="true" /> {durationLabel(m.duration)}</span> : null}
                    </span>
                  </button>
                </li>
              ))}
              {course.data && hasFinal && (
                <li className={completed ? 'is-done' : undefined}>
                  <button
                    type="button"
                    className={`outline-row${tab === 'quiz' ? ' active' : ''}${finalUnlocked || completed ? '' : ' locked'}`}
                    disabled={!finalUnlocked && !completed}
                    onClick={() => setTab('quiz')}
                  >
                    <span className={`outline-node is-final${completed ? ' is-done' : finalUnlocked ? ' is-current' : ''}`}>
                      {!finalUnlocked && !completed ? <Lock size={13} aria-hidden="true" /> : <Trophy size={13} aria-hidden="true" />}
                    </span>
                    <span className="outline-text">
                      <span className="fw-semibold">Final Assessment</span>
                      <span className="outline-meta">Pass &ge; {course.data?.passScore}%</span>
                    </span>
                  </button>
                </li>
              )}
              {course.data && completed && certId != null && has(P.certificateViewOwn) && (
                <li>
                  <button type="button" className="outline-row" onClick={() => setPreviewId(certId)}>
                    <span className="outline-node is-done"><Award size={13} aria-hidden="true" /></span>
                    <span className="outline-text">
                      <span className="fw-semibold">Certificate</span>
                      <span className="outline-meta">Preview Certificate</span>
                    </span>
                  </button>
                </li>
              )}
            </ol>
          </Card>
        </div>

        <div className="player-col">
      <Tabs
        activeKey={tab}
        onChange={setTab}
        renderTabBar={() => <></>}
        items={[
          {
            key: 'course',
            label: 'Course',
            children: courseView,
          },
          {
            key: 'quiz',
            label: 'Final Assessment',
            children: quizView,
          },
          {
            key: 'cert',
            label: 'Certificate & Feedback',
            children: !completed ? (
              <Alert type="info" showIcon message="Complete the course and pass the final assessment to earn your certificate." />
            ) : (
              <div className="d-flex flex-wrap gap-2">
                {certId != null && has(P.certificateViewOwn) && <Button icon={<Award size={14} />} type="primary" onClick={() => setPreviewId(certId)}>Preview Certificate</Button>}
                {has(P.feedbackSubmit) && <Button icon={<MessageSquare size={14} />} onClick={() => navigate(feedbackPath(id))}>Give Feedback</Button>}
              </div>
            ),
          },
        ]}
      />
        </div>
      </div>

      <CertificateModal certificateId={previewId} onClose={() => setPreviewId(null)} />
    </div>
  )
}

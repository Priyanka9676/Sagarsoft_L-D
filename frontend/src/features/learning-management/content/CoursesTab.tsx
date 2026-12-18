import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Tooltip } from 'antd'
import { Select } from '../../../components/ui/Select'
import {
  AlertTriangle, Award, BookOpen, Ban, Check, CheckCircle2, ChevronDown, ChevronRight, Clock, Eye,
  HelpCircle, Languages, Layers, LayoutGrid, List, MonitorPlay, Pencil, Plus, ShieldCheck, Target, UserRound,
} from 'lucide-react'
import type { CourseDetail as Course } from '../../../api/types'
import { useAuth } from '../../../auth/AuthContext'
import { P } from '../../../auth/privileges'
import { EmptyBlock } from '../../../components/ui/State'
import { IconButton } from '../../../components/ui/IconButton'
import { ListCard } from '../../../components/ui/ListCard'
import { StatCard } from '../../../components/ui/StatCard'
import { PillToolbar } from '../../../components/ui/Toolbar'
import { durationLabel } from '../../../utils/duration'
import { ContentCoursePreview, hasFinalAssessment } from '../ContentCoursePreview'
import { approvalOf, courseStateLabel as statusText } from './courseApproval'
import { CourseCertificate } from './CourseCertificate'
import { courseCoverUrl, moduleKindLabel, moduleTypeIcon } from './courseCover'
import { KeywordTags } from './KeywordTags'
import './courseContent.css'
import { useTemplateName } from './useTemplateName'
import { DEFAULT_GROUP_STYLE, FALLBACK_STYLES, GROUP_STYLE } from './courseGroups'

type View = 'list' | 'grid'
const STATUS_FILTERS = ['All', 'Active', 'Inactive'] as const
type StatusFilter = (typeof STATUS_FILTERS)[number]

const categoryOf = (c: Course) => c.category || 'Uncategorised'
const modulesOf = (c: Course) => [...(c.modules ?? [])].sort((a, b) => a.order - b.order)
/** Modules learners can see: the Active ones. */
const activeModulesOf = (c: Course) => modulesOf(c).filter((m) => m.status !== 'Inactive')
const moduleCountOf = (c: Course) => c.moduleCount ?? 0
/** A course with no module yet: learners cannot start it. */
const hasNoModules = (c: Course) => moduleCountOf(c) === 0
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

const NO_MODULES_TEXT = 'No modules yet. Learners cannot start it until you add one.'

function CoverThumb({ course }: { course: Course }) {
  const [failed, setFailed] = useState<string | null>(null)
  const src = courseCoverUrl(course, failed)
  return <img src={src} alt="" onError={() => setFailed(src)} className="course-row-cover" />
}

/**
 * Modules, questions, pass score and duration. Without quiz questions there is nothing to score, so neither the
 * question count nor the pass score is shown.
 */
function factsOf(course: Course): [ReactNode, string, string][] {
  const count = moduleCountOf(course)
  const questions = course.quizQuestionCount ?? 0
  const facts: ([ReactNode, string, string] | null)[] = [
    [<Layers size={14} key="m" aria-hidden="true" />, String(count), count === 1 ? 'module' : 'modules'],
    questions > 0 ? [<HelpCircle size={14} key="q" aria-hidden="true" />, String(questions), questions === 1 ? 'question' : 'questions'] : null,
    questions > 0 && hasFinalAssessment(course) && course.passScore != null ? [<Award size={14} key="p" aria-hidden="true" />, `${course.passScore}%`, 'pass'] : null,
    course.durationHours != null ? [<Clock size={14} key="d" aria-hidden="true" />, `${course.durationHours}h`, ''] : null,
  ]
  return facts.filter((t): t is [ReactNode, string, string] => !!t)
}

/** Vertical room for a hover popup: under the page's top bar, down to the bottom of the window. */
function popupBounds() {
  const header = document.querySelector('.lms-topbar')?.getBoundingClientRect().bottom ?? 64
  return { minTop: header + 8, maxBottom: window.innerHeight - 12 }
}

// Only one hover popup is open at a time: opening one closes whichever card's popup is still showing.
let activePopup: { owner: HTMLElement | null; close: () => void } | null = null

/** `onEdit` / `onToggleStatus` are absent when the user may not do it (the server refuses too). */
interface CardActions { onPreview: () => void; onEdit?: () => void; onToggleStatus?: () => void }

const isApproved = (c: Course) => approvalOf(c) === 'approved'

/** One course card of the grid: cover with quick actions, name, code and one facts line. */
function GridCard({ course, onPreview, onEdit, onToggleStatus, onAddModules }: { course: Course; onAddModules?: () => void } & CardActions) {
  const modules = activeModulesOf(course)
  const outcomes = (course.learningOutcomes ?? []).filter(Boolean)
  const [failedCover, setFailedCover] = useState<string | null>(null)
  const cover = courseCoverUrl(course, failedCover)
  const accent = (GROUP_STYLE[course.category] ?? DEFAULT_GROUP_STYLE).color

  // Hover details sit beside the card, positioned with `fixed` from the card's rect and kept under the top bar.
  const cardRef = useRef<HTMLDivElement>(null)
  const popupRef = useRef<HTMLDivElement>(null)
  const [popup, setPopup] = useState<{ top: number; left: number; maxHeight: number; side: 'right' | 'left'; anchor: number } | null>(null)
  const POPUP_W = 340
  // Closing is delayed so the pointer can cross the gap onto the popup (e.g. to scroll a long one).
  const closeTimer = useRef<number | undefined>(undefined)
  const scheduleClose = () => {
    window.clearTimeout(closeTimer.current)
    closeTimer.current = window.setTimeout(() => setPopup(null), 200)
  }
  const keepOpen = () => window.clearTimeout(closeTimer.current)
  useEffect(() => () => window.clearTimeout(closeTimer.current), [])
  const hidePopup = () => {
    window.clearTimeout(closeTimer.current)
    setPopup(null)
  }
  const showPopup = () => {
    keepOpen()
    if (activePopup && activePopup.owner !== cardRef.current) activePopup.close()
    activePopup = { owner: cardRef.current, close: hidePopup }
    const el = cardRef.current
    if (!el) return
    const r = el.getBoundingClientRect()
    const { minTop, maxBottom } = popupBounds()
    if (r.bottom <= minTop || r.top >= maxBottom) {
      setPopup(null) // card scrolled out of view
      return
    }
    const side = r.right + 14 + POPUP_W <= window.innerWidth ? 'right' : 'left'
    const left = side === 'right' ? r.right + 14 : Math.max(8, r.left - 14 - POPUP_W)
    // The arrow points at the middle of the card's cover.
    setPopup({ top: Math.max(r.top, minTop), left, maxHeight: maxBottom - minTop, side, anchor: r.top + Math.min(r.height * 0.22, 100) })
  }
  // Once rendered (and its height known), slide the popup up if it would run past the bottom of the window.
  useLayoutEffect(() => {
    const el = popupRef.current
    if (!popup || !el) return
    const { minTop, maxBottom } = popupBounds()
    const fitted = Math.max(minTop, Math.min(popup.top, maxBottom - el.offsetHeight))
    if (fitted !== popup.top) setPopup({ ...popup, top: fitted })
  }, [popup])
  // Keep the popup attached to its card while the page scrolls.
  const open = popup !== null
  useEffect(() => {
    if (!open) return
    window.addEventListener('scroll', showPopup, true)
    window.addEventListener('resize', showPopup)
    return () => {
      window.removeEventListener('scroll', showPopup, true)
      window.removeEventListener('resize', showPopup)
    }
  }, [open])
  // The popup would float over the preview / edit / status popups, so it shuts when one of them opens.
  const act = (fn: () => void) => () => { hidePopup(); fn() }

  const shownModules = modules.slice(0, 5)
  const facts = factsOf(course)
  const details = (
    <div className="chp-body">
      <div className="chp-head">
        <span className="chp-kicker">{categoryOf(course)} · {course.code}</span>
        <h3 className="chp-title">{course.name}</h3>
      </div>
      <div className="chp-main">
        <div className="chp-stats">
          {facts.map(([icon, value, label]) => (
            <span key={label || 'duration'}>{icon}{value}{label ? ` ${label}` : ''}</span>
          ))}
          {course.level && <span><BookOpen size={13} aria-hidden="true" />{course.level}</span>}
        </div>
        {hasNoModules(course) && <p className="chp-warn"><AlertTriangle size={14} aria-hidden="true" /> {NO_MODULES_TEXT}</p>}
        {course.description && <p className="chp-desc">{course.description}</p>}
        <KeywordTags keywords={course.keywords} />

        {outcomes.length > 0 && (
          <div className="chp-block">
            <div className="chp-heading">What you&apos;ll learn</div>
            <ul className="chp-outcomes">
              {outcomes.slice(0, 3).map((o, i) => (
                <li key={i}><Check size={15} strokeWidth={2.5} aria-hidden="true" /><span>{o}</span></li>
              ))}
            </ul>
            {outcomes.length > 3 && <div className="chp-more">+{outcomes.length - 3} more</div>}
          </div>
        )}

        {modules.length > 0 && (
          <div className="chp-block">
            <div className="chp-heading">Course Content</div>
            <ul className="chp-modules">
              {shownModules.map((m) => {
                const Icon = moduleTypeIcon(m.type)
                return (
                  <li key={m.id}>
                    <span className="chp-module-icon"><Icon size={15} aria-hidden="true" /></span>
                    <span className="chp-module-title">{m.title}</span>
                  </li>
                )
              })}
            </ul>
            {modules.length > shownModules.length && <div className="chp-more">+{modules.length - shownModules.length} more modules</div>}
          </div>
        )}
      </div>
    </div>
  )

  return (
    <div ref={cardRef} className="course-grid-card h-100 d-flex flex-column" data-testid="course-card" onMouseEnter={showPopup} onMouseLeave={scheduleClose}>
      <div
        className="course-grid-cover position-relative"
        role="button"
        tabIndex={0}
        aria-label={`Preview ${course.name}`}
        onClick={act(onPreview)}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); act(onPreview)() } }}
      >
        {/* The uploaded cover, or the category's default artwork when there is none (or it fails to load). */}
        <img src={cover} alt="" onError={() => setFailedCover(cover)} />
        <span className="course-grid-cover-hover" aria-hidden="true"><Eye size={16} /> Preview course</span>
        <span className="course-grid-quick" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
          {onEdit && (
            <span className="course-grid-quick-slot" title="Edit Course">
              <button type="button" aria-label={`Edit course ${course.name}`} onClick={act(onEdit)}><Pencil size={14} /></button>
            </span>
          )}
          {!onToggleStatus ? null : course.status === 'Active' ? (
            <span className="course-grid-quick-slot" title="Deactivate">
              <button type="button" aria-label={`Deactivate ${course.name}`} className="is-warn" onClick={act(onToggleStatus)}><Ban size={14} /></button>
            </span>
          ) : (
            <span className="course-grid-quick-slot" title="Re-Activate">
              <button type="button" aria-label={`Re-Activate ${course.name}`} className="is-ok" onClick={act(onToggleStatus)}><CheckCircle2 size={14} /></button>
            </span>
          )}
        </span>
        <span className={`course-grid-status ${course.status === 'Inactive' ? 'is-inactive' : 'is-active'}`}><span className="dot" />{statusText(course)}</span>
      </div>
      <div className="course-grid-body">
        <h3 className="course-grid-name">{course.name}</h3>
        <div className="course-grid-sub">
          <span className="course-grid-code">{course.code}</span>
          <span className="course-grid-mode">{[course.level, course.deliveryMode].filter(Boolean).join(' · ')}</span>
        </div>
        {course.description && <p className="course-grid-desc">{course.description}</p>}
        <KeywordTags keywords={course.keywords} max={3} />
        <div className="course-grid-facts">
          {facts.map(([icon, value, label]) => (
            <span key={label || 'duration'}>{icon}<strong>{value}</strong>{label ? ` ${label}` : null}</span>
          ))}
        </div>
        {hasNoModules(course) && (
          <div className="course-grid-next">
            <div className="course-grid-warn"><AlertTriangle size={13} aria-hidden="true" /> No modules yet</div>
            {onAddModules && <button type="button" className="course-grid-add" onClick={act(onAddModules)}><Plus size={13} aria-hidden="true" /> Add modules</button>}
          </div>
        )}
      </div>
      {popup && createPortal(
        <div
          ref={popupRef}
          className={`course-hover-popup is-${popup.side}`}
          style={{
            ['--accent' as string]: accent,
            top: popup.top,
            left: popup.left,
            width: POPUP_W,
            maxHeight: popup.maxHeight,
            ['--arrow-top' as string]: `${Math.max(18, popup.anchor - popup.top)}px`,
          }}
          onMouseEnter={keepOpen}
          onMouseLeave={scheduleClose}
        >
          {details}
        </div>,
        document.body,
      )}
    </div>
  )
}

/** Every row shows the same buttons so they line up. */
function RowActions({ course, onPreview, onEdit, onToggleStatus }: { course: Course } & CardActions) {
  return (
    <div className="course-row-actions d-flex align-items-center gap-1 flex-shrink-0" onClick={(e) => e.stopPropagation()}>
      {onEdit && <IconButton icon={<Pencil size={14} />} title="Edit Course" ariaLabel={`Edit course ${course.name}`} tone="blue" onClick={onEdit} />}
      {!onToggleStatus ? null : course.status === 'Inactive'
        ? <IconButton icon={<CheckCircle2 size={14} />} title="Re-Activate" ariaLabel={`Re-Activate ${course.name}`} tone="green" onClick={onToggleStatus} />
        : <IconButton icon={<Ban size={14} />} title="Deactivate" ariaLabel={`Deactivate ${course.name}`} tone="amber" onClick={onToggleStatus} />}
      <IconButton icon={<Eye size={14} />} title="Full Preview" ariaLabel={`Preview ${course.name}`} tone="purple" onClick={onPreview} />
    </div>
  )
}

function ListRow({ course, expanded, onToggle, first, ...actions }: { course: Course; expanded: boolean; onToggle: () => void; first: boolean } & CardActions) {
  const modules = moduleCountOf(course)
  const questions = course.quizQuestionCount ?? 0
  return (
    <div className={`course-row-wrap${expanded ? ' is-open' : ''}`} style={{ borderTop: first ? undefined : '1px solid var(--shell-line-100)' }}>
      <div
        role="button"
        tabIndex={0}
        aria-expanded={expanded}
        aria-label={`${course.name}, ${course.code}`}
        onClick={onToggle}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onToggle() } }}
        className="course-row ct-row"
        data-testid="course-row"
      >
        <div className="ct-course">
          <CoverThumb course={course} />
          <div className="min-w-0">
            <div className="course-row-title text-truncate">{course.name}</div>
            <div className="course-row-meta flex-nowrap">
              <span className="course-row-code">{course.code}</span>
              <KeywordTags keywords={course.keywords} max={3} />
            </div>
          </div>
        </div>
        <span className="ct-cell ct-level">{course.level || '—'}</span>
        <span className="ct-cell ct-modules"><Layers size={13} aria-hidden="true" /> {plural(modules, 'module')}</span>
        <span className="ct-cell ct-questions"><HelpCircle size={13} aria-hidden="true" /> {plural(questions, 'question')}</span>
        <span className={`ct-status course-status-pill ${course.status === 'Inactive' ? 'is-inactive' : 'is-active'}`}><span className="dot" />{statusText(course)}</span>
        <div className="ct-actions"><RowActions course={course} {...actions} /></div>
        <span className="course-row-chevron" aria-hidden="true"><ChevronDown size={16} /></span>
      </div>
      {expanded && <RowDetail course={course} />}
    </div>
  )
}

/** Expanded course row: curriculum in the order a learner meets it, plus a short facts column. */
function RowDetail({ course: c }: { course: Course }) {
  const templateName = useTemplateName(c)
  const modules = modulesOf(c)
  const questions = c.quizQuestionCount ?? 0
  const outcomes = (c.learningOutcomes ?? []).filter((o) => o.trim())
  const facts: { icon: ReactNode; label: string; value: string }[] = [
    ...(hasFinalAssessment(c) ? [{ icon: <Target size={15} />, label: 'Pass Score', value: c.passScore != null ? `${c.passScore}%` : 'Not set' }] : []),
    { icon: <Clock size={15} />, label: 'Duration', value: c.durationHours != null ? plural(c.durationHours, 'hour') : 'Not set' },
    ...(c.level ? [{ icon: <BookOpen size={15} />, label: 'Level', value: c.level }] : []),
    ...(c.deliveryMode ? [{ icon: <MonitorPlay size={15} />, label: 'Delivery Mode', value: c.deliveryMode }] : []),
    ...(c.language ? [{ icon: <Languages size={15} />, label: 'Language', value: c.language }] : []),
    ...(c.instructorName ? [{ icon: <UserRound size={15} />, label: 'Instructor', value: c.instructorName }] : []),
    { icon: <ShieldCheck size={15} />, label: 'Certificate Validity', value: c.certValidMonths ? plural(c.certValidMonths, 'month') : 'No expiry' },
  ]
  return (
    <div className="course-row-detail">
      <div className="crd-main">
        {hasNoModules(c) && <p className="crd-note is-warn"><AlertTriangle size={14} aria-hidden="true" /> {NO_MODULES_TEXT}</p>}
        {c.description && <p className="crd-desc">{c.description}</p>}
        {!!c.keywords?.length && (
          <div className="crd-block">
            <h4 className="crd-h">Keywords</h4>
            <KeywordTags keywords={c.keywords} />
          </div>
        )}

        {outcomes.length > 0 && (
          <div className="crd-block">
            <h4 className="crd-h">What you&apos;ll learn</h4>
            <ul className="crd-learn">
              {outcomes.map((o, i) => <li key={i}><Check size={14} aria-hidden="true" /><span>{o}</span></li>)}
            </ul>
          </div>
        )}

        <div className="crd-block">
          <div className="crd-h-row">
            <h4 className="crd-h">Course Content</h4>
            <span className="crd-meta">{plural(moduleCountOf(c), 'module')} · {plural(questions, 'quiz question')}</span>
          </div>
          <ol className="crd-list">
            {modules.length === 0 && <li className="crd-empty">No modules added yet.</li>}
            {modules.map((m, idx) => {
              const Icon = moduleTypeIcon(m.type)
              return (
                <li key={m.id} className="crd-item">
                  <span className="crd-icon"><Icon size={14} aria-hidden="true" /></span>
                  <span className="crd-title"><span className="crd-num">{idx + 1}.</span> {m.title}</span>
                  <span className="crd-type">
                    {moduleKindLabel(m)}
                    {m.duration ? ` · ${durationLabel(m.duration)}` : ''}
                    {m.status === 'Inactive' ? ' · Inactive' : ''}
                  </span>
                </li>
              )
            })}
            {hasFinalAssessment(c) && (
              <li className="crd-item is-milestone">
                <span className="crd-icon"><HelpCircle size={14} aria-hidden="true" /></span>
                <span className="crd-title">Final Quiz</span>
                <span className="crd-type">{questions === 0 ? 'No questions yet' : plural(questions, 'question')}</span>
              </li>
            )}
            <li className="crd-item is-milestone">
              <span className="crd-icon"><Award size={14} aria-hidden="true" /></span>
              <span className="crd-title">{templateName}</span>
              <span className="crd-type">Certificate</span>
            </li>
          </ol>
        </div>
      </div>

      <aside className="crd-aside">
        <h4 className="crd-h">Course Details</h4>
        <ul className="crd-facts">
          {facts.map((f) => (
            <li key={f.label}>
              <span className="crd-fact-icon">{f.icon}</span>
              <span className="crd-fact-label">{f.label}</span>
              <span className="crd-fact-value">{f.value}</span>
            </li>
          ))}
        </ul>
        <CourseCertificate course={c} />
      </aside>
    </div>
  )
}

/**
 * The Courses tab: the courses of the selected status, grouped by category, as a grid or a list.
 */
export function CoursesTab({
  courses, status, onStatusChange, categoryTypes, onNewCourse, onEdit, onToggleStatus, onAddModules,
}: {
  courses: Course[]
  /** The status tab; the page re-reads the content course list (GET /lms/content/courses?status=) when it changes, so `courses` is already that status. */
  status: StatusFilter
  onStatusChange: (status: StatusFilter) => void
  categoryTypes: string[]
  onNewCourse: () => void
  onEdit: (course: Course) => void
  onToggleStatus: (course: Course) => void
  /** opens the Modules tab on a course that has none yet */
  onAddModules?: (course: Course) => void
}) {
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('all')
  const [view, setView] = useState<View>('grid')
  const [expanded, setExpanded] = useState<Set<number>>(new Set())
  const [previewing, setPreviewing] = useState<Course | null>(null)
  const { has } = useAuth()
  const canApprove = has(P.courseApprove)

  // Category order follows the category list; any other category comes after them.
  const categories = useMemo(() => {
    const present = [...new Set(courses.map(categoryOf))]
    const known = categoryTypes.filter((t) => present.includes(t))
    return [...known, ...present.filter((p) => !known.includes(p)).sort()]
  }, [courses, categoryTypes])
  // Every category is open on first load, so the courses are on screen without a click.
  const [open, setOpen] = useState<Set<string>>(new Set())
  const openInit = useRef(false)
  useEffect(() => {
    if (openInit.current || !categories.length) return
    openInit.current = true
    setOpen(new Set(categories))
  }, [categories])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return courses.filter((c) => (status === 'All' || c.status === status) && (category === 'all' || categoryOf(c) === category) && (!q || `${c.name} ${c.code} ${(c.keywords ?? []).join(' ')}`.toLowerCase().includes(q)))
  }, [courses, query, status, category])

  const styleFor = (name: string) => GROUP_STYLE[name] ?? (categories.length > 1 ? FALLBACK_STYLES[categories.indexOf(name) % FALLBACK_STYLES.length] : DEFAULT_GROUP_STYLE)
  const groups = categories.filter((g) => category === 'all' || g === category).map((g) => ({ name: g, courses: filtered.filter((c) => categoryOf(c) === g) }))
  const toggleGroup = (g: string) => setOpen((prev) => { const n = new Set(prev); if (n.has(g)) n.delete(g); else n.add(g); return n })
  const toggleRow = (id: number) => setExpanded((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n })
  // Without course.approve only a draft or rejected course can be edited, and none can be switched on.
  const actionsFor = (c: Course): CardActions => ({
    onPreview: () => setPreviewing(c),
    onEdit: canApprove || approvalOf(c) === 'draft' || approvalOf(c) === 'rejected' ? () => onEdit(c) : undefined,
    onToggleStatus: canApprove && isApproved(c) ? () => onToggleStatus(c) : undefined,
  })

  const activeCount = courses.filter((c) => c.status === 'Active').length
  const inactiveCount = courses.filter((c) => c.status === 'Inactive').length
  const moduleTotal = courses.reduce((n, c) => n + moduleCountOf(c), 0)
  const questionTotal = courses.reduce((n, c) => n + (c.quizQuestionCount ?? 0), 0)

  return (
    <>
      {/* Only the list the API returned for the selected status is loaded: a card is shown only when its count is known. */}
      <div className="row row-cols-2 row-cols-lg-auto g-3 mb-3 course-stats">
        {status === 'All' && <div className="col"><StatCard icon={<BookOpen size={20} />} label="Total Courses" value={courses.length} hint="All courses in the system" tone="purple" /></div>}
        {status !== 'Inactive' && <div className="col"><StatCard icon={<CheckCircle2 size={20} />} label="Active Courses" value={activeCount} hint="Available to learners" tone="green" /></div>}
        {status !== 'Active' && <div className="col"><StatCard icon={<Ban size={20} />} label="Inactive Courses" value={inactiveCount} hint="Unavailable to learners" tone="slate" /></div>}
        <div className="col"><StatCard icon={<Layers size={20} />} label="Total Modules" value={moduleTotal} hint="In the courses shown" tone="blue" /></div>
        <div className="col"><StatCard icon={<HelpCircle size={20} />} label="Total Questions" value={questionTotal} hint="Quiz questions in these courses" tone="amber" /></div>
      </div>

      <ListCard className="mb-3">
        <PillToolbar<StatusFilter>
          query={query}
          onQueryChange={setQuery}
          searchPlaceholder="Title, code or keyword"
          searchLabel="Search Courses"
          filters={STATUS_FILTERS}
          activeFilter={status}
          onFilterChange={onStatusChange}
          filterLabel="Status"
          newLabel="New Course"
          onNew={onNewCourse}
          extra={
            <>
              <Select
                aria-label="Category"
                value={category}
                onChange={setCategory}
                style={{ width: 180 }}
                options={[{ value: 'all', label: 'All Categories' }, ...categories.map((c) => ({ value: c, label: c }))]}
              />
              <div className="view-toggle" role="group" aria-label="View">
                <Tooltip title="List View"><button type="button" className={view === 'list' ? 'is-active' : ''} aria-pressed={view === 'list'} aria-label="List View" onClick={() => setView('list')}><List size={14} /></button></Tooltip>
                <Tooltip title="Grid View"><button type="button" className={view === 'grid' ? 'is-active' : ''} aria-pressed={view === 'grid'} aria-label="Grid View" onClick={() => setView('grid')}><LayoutGrid size={14} /></button></Tooltip>
              </div>
            </>
          }
        />
      </ListCard>

      {courses.length === 0 ? (
        <EmptyBlock text="No courses yet. Use New Course to add the first one." />
      ) : filtered.length === 0 ? (
        <EmptyBlock text="No courses match your search." />
      ) : (
        <div className="d-flex flex-column gap-3">
          {groups.map(({ name, courses: inGroup }) => {
            const closed = !open.has(name)
            const gs = styleFor(name)
            return (
              <section key={name} className="course-group flex-shrink-0" style={{ ['--accent' as string]: gs.color, ['--accent-bg' as string]: gs.bg } as CSSProperties}>
                <div
                  role="button"
                  tabIndex={0}
                  aria-expanded={!closed}
                  className="course-group-header d-flex align-items-center justify-content-between"
                  onClick={() => toggleGroup(name)}
                  onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleGroup(name) } }}
                >
                  <div className="d-flex align-items-center gap-3 min-w-0">
                    <span className="course-group-icon">{gs.icon}</span>
                    <div className="min-w-0">
                      <h2 className="course-group-title mb-0">{name}</h2>
                      {gs.blurb && <div className="course-group-blurb">{gs.blurb}</div>}
                    </div>
                  </div>
                  <div className="d-flex align-items-center gap-3 flex-shrink-0">
                    <span className="course-group-count">{plural(inGroup.length, 'course')}</span>
                    <span className="course-group-chevron">{closed ? <ChevronRight size={15} aria-hidden="true" /> : <ChevronDown size={15} aria-hidden="true" />}</span>
                  </div>
                </div>
                {closed ? null : inGroup.length === 0 ? (
                  <p className="small mb-0 p-3" style={{ color: 'var(--shell-text-400)' }}>No courses match your filters in this layer.</p>
                ) : view === 'grid' ? (
                  <div className="course-grid p-3">
                    {inGroup.map((c) => <div key={c.id}><GridCard course={c} {...actionsFor(c)} onAddModules={onAddModules && (canApprove || !isApproved(c)) ? () => onAddModules(c) : undefined} /></div>)}
                  </div>
                ) : (
                  <div className="d-flex flex-column px-2 pb-2">
                    <div className="ct-head" aria-hidden="true">
                      <span>Course</span><span className="ct-level">Level</span><span className="ct-modules">Modules</span><span className="ct-questions">Questions</span><span>Status</span><span>Actions</span><span />
                    </div>
                    {inGroup.map((c, i) => (
                      <ListRow key={c.id} course={c} first={i === 0} expanded={expanded.has(c.id)} onToggle={() => toggleRow(c.id)} {...actionsFor(c)} />
                    ))}
                  </div>
                )}
              </section>
            )
          })}
        </div>
      )}

      <ContentCoursePreview key={previewing?.id ?? 'none'} course={previewing} onClose={() => setPreviewing(null)} />
    </>
  )
}

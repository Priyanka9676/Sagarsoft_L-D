import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { Button, ConfigProvider, Input, Tooltip } from 'antd'
import dayjs from 'dayjs'
import { ArrowRight, Award, BookOpen, CalendarDays, Check, CheckCircle2, Download, Eye, EyeOff, LayoutGrid, Library, List, LucideProvider, MessageSquare, Play, PlayCircle, Search, Timer } from 'lucide-react'
import { exportMyLearning, getMyLearning, type LearningTab } from '../../api/self'
import type { MyLearning, MyLearningItem } from '../../api/types'
import { useAuth } from '../../auth/AuthContext'
import { P } from '../../auth/privileges'
import { IconButton } from '../../components/ui/IconButton'
import { EmptyBlock, ErrorBlock, LoadingBlock } from '../../components/ui/State'
import { TruncatedText } from '../../components/ui/TruncatedText'
import { useNotify } from '../../hooks/useNotify'
import { useQuery } from '../../hooks/useQuery'
import { useContentTheme } from '../learning-management/content/contentTheme'
import '../learning-management/content/contentPage.css'
import { courseCoverUrl } from '../learning-management/content/courseCover'
import { DEFAULT_GROUP_STYLE, GROUP_STYLE } from '../learning-management/content/courseGroups'
import { CertificateModal } from './CertificateModal'
import { coursePath, feedbackPath, parseLearningTab } from './learningTabs'

/** Router state the final assessment sends with its redirect to the Completed tab after a pass. */
export interface LearningArrival { passedEnrollmentId: number; certificateId?: number | null }

/** What an empty tab says, in the learner's words. */
const EMPTY_TEXT: Record<LearningTab, string> = {
  assigned: 'No courses have been assigned to you yet.',
  not_started: 'No courses are waiting to be started.',
  in_progress: 'No courses in progress right now.',
  completed: "You haven't completed any courses yet.",
  expired: 'No expired courses.',
}

type View = 'grid' | 'list'
const day = (iso?: string) => (iso ? dayjs(iso).format('DD MMM YYYY') : '')

const statusOf = (item: MyLearningItem) =>
  item.status === 'completed' ? { label: 'Completed', tone: 'active' }
    : item.isExpired ? { label: 'Expired', tone: 'red' }
      : item.status === 'in_progress' ? { label: 'In Progress', tone: 'amber' }
        : { label: 'Not Started', tone: 'slate' }

function StatusPill({ item, className = '' }: { item: MyLearningItem; className?: string }) {
  const { label, tone } = statusOf(item)
  return <span className={`course-status-pill is-${tone} ${className}`.trim()}><span className="dot" />{label}</span>
}

/** The course's uploaded cover, or its category's default artwork when it has none (or the upload fails to load). */
function CourseCover({ item, className }: { item: MyLearningItem; className?: string }) {
  const [failed, setFailed] = useState<string | null>(null)
  const src = courseCoverUrl({ coverImageUrl: item.coverImageUrl, category: item.category ?? '' }, failed)
  return <img src={src} alt="" className={className} onError={() => setFailed(src)} />
}

const categoryOf = (item: MyLearningItem) => item.category || 'Uncategorised'
const accentOf = (category: string) => ({ ['--accent' as string]: (GROUP_STYLE[category] ?? DEFAULT_GROUP_STYLE).color }) as CSSProperties
const Category = ({ item }: { item: MyLearningItem }) => <span className="learning-category" style={accentOf(categoryOf(item))}>{categoryOf(item)}</span>

/** The course name on up to two lines; only when that cuts it off does hovering show it in full. */
function CourseName({ name }: { name: string }) {
  const [cutOff, setCutOff] = useState(false)
  return (
    <Tooltip title={cutOff ? name : undefined}>
      <h3 className="course-grid-name" onMouseEnter={(e) => setCutOff(e.currentTarget.scrollHeight > e.currentTarget.clientHeight)}>{name}</h3>
    </Tooltip>
  )
}

/** "28 Oct to 31 Oct 2026": the year is said once when both dates share it. */
const dateRange = (start?: string, end?: string) =>
  start && end && dayjs(start).year() === dayjs(end).year() ? `${dayjs(start).format('DD MMM')} to ${day(end)}` : [day(start), day(end)].filter(Boolean).join(' to ')

function Schedule({ item }: { item: MyLearningItem }) {
  return (
    <>
      {item.batchName && <div className="learning-batch-row"><span className="course-grid-code learning-batch"><TruncatedText>{item.batchName}</TruncatedText></span></div>}
      <div className="learning-facts">
        {(item.startDate || item.endDate) && <span className="learning-fact"><CalendarDays size={13} aria-hidden="true" />{dateRange(item.startDate, item.endDate)}</span>}
        {item.dueDate && <span className="learning-fact"><Timer size={13} aria-hidden="true" />Due {day(item.dueDate)}</span>}
      </div>
    </>
  )
}

function Outcome({ item }: { item: MyLearningItem }) {
  return item.status === 'completed' ? (
    <div className="learning-earned">
      <span className="learning-earned-icon" aria-hidden="true"><Award size={16} /></span>
      <div className="min-w-0">
        <div className="learning-earned-title">Certificate Earned</div>
        {item.certificateNumber && <TruncatedText className="learning-earned-number">{item.certificateNumber}</TruncatedText>}
      </div>
    </div>
  ) : (
    <div>
      <div className="learning-progress-head"><span>Progress</span><strong>{item.progressPct}%</strong></div>
      <div className="learning-bar"><div className="learning-bar-fill" style={{ width: `${item.progressPct}%` }} /></div>
    </div>
  )
}

/** Every action is an icon with the app's tooltip, the platform's row actions; the ones that open a page stay links. */
function Actions({ item, tab, onCertificate, coverPreviews = false, withCertificate = true }: { item: MyLearningItem; tab: LearningTab; onCertificate: (id: number) => void; coverPreviews?: boolean; withCertificate?: boolean }) {
  const { has } = useAuth()
  const done = item.status === 'completed'
  const start = item.status === 'in_progress' ? 'Continue course' : 'Start course'
  return (
    <div className="course-row-actions d-flex align-items-center gap-1 flex-shrink-0">
      {!item.isExpired && !done && has(P.learningLaunch) && (
        <Tooltip title={start}><Link to={coursePath(item.enrollmentId, tab)} className="tenant-action is-purple" aria-label={start}><Play size={14} /></Link></Tooltip>
      )}
      {done && has(P.learningLaunch) && (item.canReview ? !coverPreviews && (
        <Tooltip title={item.endDate ? `Preview course (until ${day(item.endDate)})` : 'Preview Course'}><Link to={coursePath(item.enrollmentId, tab)} className="tenant-action is-purple" aria-label="Preview Course"><Eye size={14} /></Link></Tooltip>
      ) : (
        <Tooltip title={`Preview ended on ${day(item.endDate)}`}><span className="tenant-action is-off learning-action-done" role="img" aria-label={`Preview ended on ${day(item.endDate)}`}><EyeOff size={14} /></span></Tooltip>
      ))}
      {withCertificate && done && item.certificateId != null && has(P.certificateViewOwn) && <IconButton icon={<Award size={14} />} title="Preview Certificate" tone="purple" onClick={() => onCertificate(item.certificateId!)} />}
      {done && !item.feedbackSubmitted && has(P.feedbackSubmit) && (
        <Tooltip title="Give Feedback"><Link to={feedbackPath(item.enrollmentId)} className="tenant-action is-blue" aria-label="Give Feedback"><MessageSquare size={14} /></Link></Tooltip>
      )}
      {done && item.feedbackSubmitted && <Tooltip title="Feedback Sent"><span className="tenant-action is-green learning-action-done" role="img" aria-label="Feedback Sent"><Check size={14} /></span></Tooltip>}
    </div>
  )
}

type CourseProps = { item: MyLearningItem; tab: LearningTab; onCertificate: (id: number) => void }

/** The date the learner has to finish by: the due date, or else the batch's last day. */
const deadlineOf = (item: MyLearningItem) => item.dueDate || item.endDate

/** "3 days left" and the like for a course that is still open; nothing for a finished or closed one. */
function timeLeft(item: MyLearningItem) {
  const by = deadlineOf(item)
  if (!by || item.status === 'completed' || item.isExpired) return null
  const days = dayjs(by).startOf('day').diff(dayjs().startOf('day'), 'day')
  if (days < 0) return { text: 'Overdue', urgent: true }
  return { text: days === 0 ? 'Last day today' : `${days} day${days === 1 ? '' : 's'} left`, urgent: days <= 3 }
}

/** Open courses first (the ones already begun ahead), then completed, then expired; soonest deadline first. */
const rank = (item: MyLearningItem) => (item.status === 'completed' ? 2 : item.isExpired ? 3 : item.status === 'in_progress' ? 0 : 1)
const byUrgency = (a: MyLearningItem, b: MyLearningItem) => rank(a) - rank(b) || (deadlineOf(a) ?? '9999').localeCompare(deadlineOf(b) ?? '9999')

function CourseCard({ item, tab, onCertificate }: CourseProps) {
  const { has } = useAuth()
  const done = item.status === 'completed'
  const canLaunch = has(P.learningLaunch)
  // as on Course Content: a completed course that can still be opened offers "Preview course" on its cover
  const coverPreviews = done && !!item.canReview && canLaunch
  const left = timeLeft(item)
  const start = item.status === 'in_progress' ? 'Continue course' : 'Start course'
  return (
    <div className={`course-grid-card learning-card h-100 d-flex flex-column${item.isExpired && !done ? ' is-expired' : ''}`} data-testid="learning-card">
      <div className="course-grid-cover position-relative">
        <CourseCover item={item} />
        {coverPreviews && (
          <Link to={coursePath(item.enrollmentId, tab)} className="learning-cover-link" aria-label="Preview Course">
            <span className="course-grid-cover-hover" aria-hidden="true"><Eye size={16} /> Preview course</span>
          </Link>
        )}
        <StatusPill item={item} className="learning-card-status" />
      </div>
      <div className="course-grid-body">
        <Category item={item} />
        <CourseName name={item.courseName} />
        <Schedule item={item} />
        <div className="learning-card-foot">
          <Outcome item={item} />
          <div className="learning-card-actions">
            {done ? (
              <>
                {item.certificateId != null && has(P.certificateViewOwn) && (
                  <button type="button" className="learning-cta is-soft" aria-label="Preview Certificate" onClick={() => onCertificate(item.certificateId!)}><Award size={14} aria-hidden="true" />View certificate</button>
                )}
                <Actions item={item} tab={tab} onCertificate={onCertificate} coverPreviews={coverPreviews} withCertificate={false} />
              </>
            ) : item.isExpired ? (
              <span className="learning-closed"><Timer size={14} aria-hidden="true" />{item.endDate ? `Closed on ${day(item.endDate)}` : 'This course has closed'}</span>
            ) : (
              <>
                {canLaunch && <Link to={coursePath(item.enrollmentId, tab)} className="learning-cta"><Play size={14} aria-hidden="true" />{start}</Link>}
                {left && <span className={`learning-left${left.urgent ? ' is-urgent' : ''}`}>{left.text}</span>}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

/** The one course to carry on with, at the top of All. */
function Spotlight({ item, tab }: { item: MyLearningItem; tab: LearningTab }) {
  const begun = item.status === 'in_progress'
  const left = timeLeft(item)
  return (
    <section className="learning-spotlight" aria-label="Up next">
      <CourseCover item={item} className="learning-spotlight-cover" />
      <div className="learning-spotlight-main">
        <div className="learning-spotlight-kicker">{begun ? 'Pick up where you left off' : 'Up next for you'}</div>
        <TruncatedText className="learning-spotlight-name">{item.courseName}</TruncatedText>
        <div className="learning-spotlight-meta">
          {item.batchName && <span>{item.batchName}</span>}
          {deadlineOf(item) && <span>Due {day(deadlineOf(item))}</span>}
          {left && <span className={`learning-left${left.urgent ? ' is-urgent' : ''}`}>{left.text}</span>}
        </div>
      </div>
      <div className="learning-spotlight-progress">
        <div className="learning-progress-head"><span>Progress</span><strong>{item.progressPct}%</strong></div>
        <div className="learning-bar"><div className="learning-bar-fill" style={{ width: `${item.progressPct}%` }} /></div>
      </div>
      <Link to={coursePath(item.enrollmentId, tab)} className="learning-cta is-large">{begun ? 'Continue learning' : 'Start learning'}<ArrowRight size={16} aria-hidden="true" /></Link>
    </section>
  )
}

/** One course in the list: the platform's course row, with progress in place of its expand arrow (there is nothing to expand). */
function CourseRow({ item, tab, onCertificate, first }: CourseProps & { first: boolean }) {
  return (
    <div className="course-row-wrap" style={{ borderTop: first ? undefined : '1px solid var(--shell-line-100)' }}>
      <div className="course-row learning-row d-flex align-items-center gap-3" data-testid="learning-row">
        <CourseCover item={item} className="course-row-cover" />
        <div className="flex-grow-1 min-w-0">
          <TruncatedText className="course-row-title">{item.courseName}</TruncatedText>
          <div className="course-row-meta">
            <Category item={item} />
            {item.batchName && <span className="course-row-code">{item.batchName}</span>}
            {(item.startDate || item.endDate) && <span className="course-row-stat"><CalendarDays size={13} aria-hidden="true" /> {day(item.startDate)} to {day(item.endDate)}</span>}
            {item.dueDate && <span className="course-row-stat"><Timer size={13} aria-hidden="true" /> Due {day(item.dueDate)}</span>}
            {item.certificateNumber && <span className="course-row-stat"><Award size={13} aria-hidden="true" /> {item.certificateNumber}</span>}
          </div>
        </div>
        <div className="learning-row-progress">
          <div className="learning-progress-head"><span>Progress</span><strong>{item.progressPct}%</strong></div>
          <div className="learning-bar"><div className="learning-bar-fill" style={{ width: `${item.progressPct}%` }} /></div>
        </div>
        <StatusPill item={item} />
        <Actions item={item} tab={tab} onCertificate={onCertificate} />
      </div>
    </div>
  )
}

export default function MyLearningPage() {
  const contentTheme = useContentTheme()
  const [params, setParams] = useSearchParams()
  const tab: LearningTab = parseLearningTab(params.get('tab')) ?? 'assigned'
  const { has } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  /** set when the learner just passed the final assessment: open the certificate once, then forget it */
  const arrival = useRef<LearningArrival | null>((location.state as LearningArrival | null) ?? null)
  // Loaded tabs are kept, so switching back does not refetch; a mutation clears them.
  const [cache, setCache] = useState<Partial<Record<LearningTab, MyLearning>>>({})
  const [stats, setStats] = useState<MyLearning['stats'] | null>(null)
  const { error, loading, refetch } = useQuery(async (signal) => {
    const r = await getMyLearning(tab, signal)
    setCache((c) => ({ ...c, [tab]: r }))
    setStats(r.stats)
    return r
  }, tab, !cache[tab])
  const [certificateId, setCertificateId] = useState<number | null>(null)
  const [view, setView] = useState<View>('grid')
  const [query, setQuery] = useState('')
  const notify = useNotify()

  const current = cache[tab]
  const needle = query.trim().toLowerCase()
  const all = current?.items ?? []
  // The category chips: the platform's categories in its order, then any other.
  const present = [...new Set(all.map(categoryOf))]
  const known = Object.keys(GROUP_STYLE).filter((g) => present.includes(g))
  const categories = [...known, ...present.filter((g) => !known.includes(g)).sort()]
  const [picked, setPicked] = useState<string | null>(null)
  const category = picked && present.includes(picked) ? picked : null
  const items = all
    .filter((i) => (!category || categoryOf(i) === category) && (!needle || `${i.courseName} ${i.batchName ?? ''}`.toLowerCase().includes(needle)))
    .sort(byUrgency)
  const s = stats
  const showTab = (k: LearningTab) => {
    setPicked(null)
    setParams(k === 'assigned' ? {} : { tab: k }, { replace: true })
  }
  // "Up next" belongs to the whole list: not to a status filter, a category or search results.
  const upNext = tab === 'assigned' && !needle && !category && has(P.learningLaunch) ? items.find((i) => rank(i) < 2) : undefined

  // Arrived from a passed final assessment: drop the router state (a refresh must not reopen it) and open the
  // certificate. When the submit response carried no certificate id, take it from the learner's Completed card.
  useEffect(() => {
    if (location.state) navigate(`${location.pathname}${location.search}`, { replace: true, state: null })
  }, []) // eslint-disable-line
  useEffect(() => {
    const a = arrival.current
    if (!a || !has(P.certificateViewOwn)) return
    const id = a.certificateId ?? (tab === 'completed' ? current?.items.find((i) => i.enrollmentId === a.passedEnrollmentId)?.certificateId : null)
    if (id == null) return
    arrival.current = null
    setCertificateId(id)
  }, [current, tab]) // eslint-disable-line

  return (
    // The platform's antd theme and page styles (as on Course Content): its search box, buttons and font sizes.
    <ConfigProvider theme={contentTheme}>
    {/* the platform draws every icon with a 1.75 stroke */}
    <LucideProvider strokeWidth={1.75}>
    <div className="lms-content-page">
      {s && (
        <div className="learning-stats" role="group" aria-label="Course Status">
          {([
            { key: 'assigned', label: 'Total', value: s.total, tone: 'slate', icon: <Library size={18} /> },
            { key: 'not_started', label: 'Not Started', value: s.notStarted, tone: 'violet', icon: <BookOpen size={18} /> },
            { key: 'in_progress', label: 'In Progress', value: s.inProgress, tone: 'blue', icon: <PlayCircle size={18} /> },
            { key: 'completed', label: 'Completed', value: s.completed, tone: 'green', icon: <CheckCircle2 size={18} /> },
            { key: 'expired', label: 'Expired', value: s.expired, tone: 'red', icon: <Timer size={18} /> },
          ] as const).map((k) => (
            <button key={k.key} type="button" className={`col learning-stat is-${k.tone}${tab === k.key ? ' is-active' : ''}`} aria-pressed={tab === k.key} onClick={() => showTab(k.key)}>
              <span className="learning-stat-icon" aria-hidden="true">{k.icon}</span>
              <span className="learning-stat-text"><span className="learning-stat-label">{k.label}</span><span className="learning-stat-value">{k.value}</span></span>
            </button>
          ))}
          <div className="col learning-stat is-completion">
            <span className="learning-ring" style={{ ['--pct' as string]: s.completionPct } as CSSProperties} aria-hidden="true" />
            <span className="learning-stat-text"><span className="learning-stat-label">Completion</span><span className="learning-stat-value">{s.completionPct}%</span></span>
          </div>
        </div>
      )}

      {upNext && <Spotlight item={upNext} tab={tab} />}

      <div className="learning-tools">
        {categories.length > 1 && (
          <div className="learning-chips" role="group" aria-label="Category">
            <button type="button" className={`learning-chip${category ? '' : ' is-active'}`} aria-pressed={!category} onClick={() => setPicked(null)}>All categories<span>{all.length}</span></button>
            {categories.map((name) => (
              <button key={name} type="button" className={`learning-chip${category === name ? ' is-active' : ''}`} style={accentOf(name)} aria-pressed={category === name} onClick={() => setPicked(name)}>
                <i aria-hidden="true" />{name}<span>{all.filter((i) => categoryOf(i) === name).length}</span>
              </button>
            ))}
          </div>
        )}
        <div className="learning-tools-end">
          {/* a search looks through every category, so no match is hidden */}
          <Input allowClear className="learning-search" aria-label="Search Courses" placeholder="Search by course or batch" prefix={<Search size={14} aria-hidden="true" />} value={query} onChange={(e) => { setPicked(null); setQuery(e.target.value) }} />
          <div className="view-toggle" role="group" aria-label="View">
            <Tooltip title="List View"><button type="button" className={view === 'list' ? 'is-active' : ''} aria-pressed={view === 'list'} aria-label="List View" onClick={() => setView('list')}><List size={14} /></button></Tooltip>
            <Tooltip title="Grid View"><button type="button" className={view === 'grid' ? 'is-active' : ''} aria-pressed={view === 'grid'} aria-label="Grid View" onClick={() => setView('grid')}><LayoutGrid size={14} /></button></Tooltip>
          </div>
          <Button icon={<Download size={14} />} onClick={() => exportMyLearning().catch(notify.error)}>Export Excel</Button>
        </div>
      </div>

      {!current && loading ? <LoadingBlock /> : !current && error ? <ErrorBlock error={error} onRetry={refetch} /> : current && current.items.length === 0 ? (
        <EmptyBlock text={EMPTY_TEXT[tab]} />
      ) : items.length === 0 ? (
        <EmptyBlock text="No courses match your search." />
      ) : view === 'grid' ? (
        <div className="course-grid learning-grid">
          {items.map((i) => <div key={i.enrollmentId}><CourseCard item={i} tab={tab} onCertificate={setCertificateId} /></div>)}
        </div>
      ) : (
        <div className="learning-list d-flex flex-column">
          {items.map((i, n) => <CourseRow key={i.enrollmentId} item={i} tab={tab} onCertificate={setCertificateId} first={n === 0} />)}
        </div>
      )}

      <CertificateModal certificateId={certificateId} onClose={() => setCertificateId(null)} />
    </div>
    </LucideProvider>
    </ConfigProvider>
  )
}

import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { Button, ConfigProvider, Tooltip } from 'antd'
import dayjs from 'dayjs'
import { Award, BookOpen, CalendarDays, Check, CheckCircle2, ChevronDown, ChevronRight, Download, Eye, EyeOff, LayoutGrid, Library, List, LucideProvider, MessageSquare, Play, PlayCircle, Timer, TrendingUp } from 'lucide-react'
import { exportMyLearning, getMyLearning, type LearningTab } from '../../api/self'
import type { MyLearning, MyLearningItem } from '../../api/types'
import { useAuth } from '../../auth/AuthContext'
import { P } from '../../auth/privileges'
import { IconButton } from '../../components/ui/IconButton'
import { ListCard } from '../../components/ui/ListCard'
import { EmptyBlock, ErrorBlock, LoadingBlock } from '../../components/ui/State'
import { StatCard } from '../../components/ui/StatCard'
import { PillToolbar } from '../../components/ui/Toolbar'
import { TruncatedText } from '../../components/ui/TruncatedText'
import { useNotify } from '../../hooks/useNotify'
import { useQuery } from '../../hooks/useQuery'
import { useContentTheme } from '../learning-management/content/contentTheme'
import '../learning-management/content/contentPage.css'
import { courseCoverUrl } from '../learning-management/content/courseCover'
import { DEFAULT_GROUP_STYLE, FALLBACK_STYLES, GROUP_STYLE } from '../learning-management/content/courseGroups'
import { CertificateModal } from './CertificateModal'
import { coursePath, feedbackPath, LEARNING_TABS, parseLearningTab } from './learningTabs'

/** Router state the final assessment sends with its redirect to the Completed tab after a pass. */
export interface LearningArrival { passedEnrollmentId: number; certificateId?: number | null }

const TABS = LEARNING_TABS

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
function Actions({ item, tab, onCertificate, coverPreviews = false }: { item: MyLearningItem; tab: LearningTab; onCertificate: (id: number) => void; coverPreviews?: boolean }) {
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
      {done && item.certificateId != null && has(P.certificateViewOwn) && <IconButton icon={<Award size={14} />} title="Preview Certificate" tone="purple" onClick={() => onCertificate(item.certificateId!)} />}
      {done && !item.feedbackSubmitted && has(P.feedbackSubmit) && (
        <Tooltip title="Give Feedback"><Link to={feedbackPath(item.enrollmentId)} className="tenant-action is-blue" aria-label="Give Feedback"><MessageSquare size={14} /></Link></Tooltip>
      )}
      {done && item.feedbackSubmitted && <Tooltip title="Feedback Sent"><span className="tenant-action is-green learning-action-done" role="img" aria-label="Feedback Sent"><Check size={14} /></span></Tooltip>}
    </div>
  )
}

type CourseProps = { item: MyLearningItem; tab: LearningTab; onCertificate: (id: number) => void }

function CourseCard({ item, tab, onCertificate }: CourseProps) {
  const { has } = useAuth()
  // as on Course Content: a completed course that can still be opened offers "Preview course" on its cover
  const coverPreviews = item.status === 'completed' && !!item.canReview && has(P.learningLaunch)
  return (
    <div className="course-grid-card learning-card h-100 d-flex flex-column" data-testid="learning-card">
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
        <CourseName name={item.courseName} />
        <Schedule item={item} />
        <div className={`learning-card-foot${item.status === 'completed' ? ' is-done' : ''}`}>
          <div className="flex-grow-1 min-w-0"><Outcome item={item} /></div>
          <Actions item={item} tab={tab} onCertificate={onCertificate} coverPreviews={coverPreviews} />
        </div>
      </div>
    </div>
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

const categoryOf = (item: MyLearningItem) => item.category || 'Uncategorised'
const plural = (n: number) => `${n} course${n === 1 ? '' : 's'}`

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
  const tabLabel = TABS.find((t) => t.key === tab)?.label
  const needle = query.trim().toLowerCase()
  const items = (current?.items ?? []).filter((i) => !needle || `${i.courseName} ${i.batchName ?? ''}`.toLowerCase().includes(needle))
  const s = stats
  // Groups in the platform's order; any other category comes after them.
  const categories = useMemo(() => {
    const present = [...new Set(items.map(categoryOf))]
    const known = Object.keys(GROUP_STYLE).filter((g) => present.includes(g))
    return [...known, ...present.filter((g) => !known.includes(g)).sort()]
  }, [items])
  // Only the first group starts open, on each tab; a search opens them all, so no match is hidden. This holds the groups
  // the learner has flipped from that.
  const [flipped, setFlipped] = useState<Set<string>>(new Set())
  const toggleGroup = (g: string) => setFlipped((prev) => { const n = new Set(prev); if (n.has(g)) n.delete(g); else n.add(g); return n })
  // Another category's colour and icon are fine for one the platform has no look for; its description would not be true.
  const styleFor = (g: string) => GROUP_STYLE[g] ?? (categories.length > 1 ? { ...FALLBACK_STYLES[categories.indexOf(g) % FALLBACK_STYLES.length], blurb: '' } : DEFAULT_GROUP_STYLE)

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
        <div className="row row-cols-2 row-cols-lg-3 g-3 learning-stats">
          <div className="col"><StatCard icon={<Library size={20} />} label="Total" value={s.total} hint="All assigned courses" tone="slate" /></div>
          <div className="col"><StatCard icon={<BookOpen size={20} />} label="Not Started" value={s.notStarted} hint="Waiting for you to begin" tone="purple" /></div>
          <div className="col"><StatCard icon={<PlayCircle size={20} />} label="In Progress" value={s.inProgress} hint="Currently learning" tone="blue" /></div>
          <div className="col"><StatCard icon={<CheckCircle2 size={20} />} label="Completed" value={s.completed} hint="Finished courses" tone="green" /></div>
          <div className="col"><StatCard icon={<Timer size={20} />} label="Expired" value={s.expired} hint="Past the end date" tone="red" /></div>
          <div className="col"><StatCard icon={<TrendingUp size={20} />} label="Completion" value={`${s.completionPct}%`} hint="Of assigned courses" tone="amber" /></div>
        </div>
      )}

      <ListCard className="mt-4 mb-4">
        <PillToolbar<string>
          query={query}
          onQueryChange={setQuery}
          searchPlaceholder="Search by course or batch"
          searchLabel="Search Courses"
          filters={TABS.map((t) => t.label)}
          activeFilter={tabLabel}
          onFilterChange={(label) => {
            const k = TABS.find((t) => t.label === label)?.key ?? 'assigned'
            setFlipped(new Set())
            setParams(k === 'assigned' ? {} : { tab: k }, { replace: true })
          }}
          filterLabel="Course Status"
          extra={
            <>
              <div className="view-toggle" role="group" aria-label="View">
                <Tooltip title="List View"><button type="button" className={view === 'list' ? 'is-active' : ''} aria-pressed={view === 'list'} aria-label="List View" onClick={() => setView('list')}><List size={14} /></button></Tooltip>
                <Tooltip title="Grid View"><button type="button" className={view === 'grid' ? 'is-active' : ''} aria-pressed={view === 'grid'} aria-label="Grid View" onClick={() => setView('grid')}><LayoutGrid size={14} /></button></Tooltip>
              </div>
              <Button icon={<Download size={14} />} onClick={() => exportMyLearning().catch(notify.error)}>Export Excel</Button>
            </>
          }
        />
      </ListCard>

      {!current && loading ? <LoadingBlock /> : !current && error ? <ErrorBlock error={error} onRetry={refetch} /> : current && current.items.length === 0 ? (
        <EmptyBlock text={EMPTY_TEXT[tab]} />
      ) : items.length === 0 ? (
        <EmptyBlock text="No courses match your search." />
      ) : (
        <div className="d-flex flex-column gap-3">
          {categories.map((name, position) => {
            const inGroup = items.filter((i) => categoryOf(i) === name)
            const open = (!!needle || position === 0) !== flipped.has(name)
            const gs = styleFor(name)
            return (
              <section key={name} className="course-group flex-shrink-0" style={{ ['--accent' as string]: gs.color, ['--accent-bg' as string]: gs.bg } as CSSProperties}>
                <div
                  role="button"
                  tabIndex={0}
                  aria-expanded={open}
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
                    <span className="course-group-count">{plural(inGroup.length)}</span>
                    <span className="course-group-chevron">{open ? <ChevronDown size={15} aria-hidden="true" /> : <ChevronRight size={15} aria-hidden="true" />}</span>
                  </div>
                </div>
                {open && (view === 'grid' ? (
                  <div className="course-grid learning-grid p-3">
                    {inGroup.map((i) => <div key={i.enrollmentId}><CourseCard item={i} tab={tab} onCertificate={setCertificateId} /></div>)}
                  </div>
                ) : (
                  <div className="d-flex flex-column px-2 pb-2">
                    {inGroup.map((i, n) => <CourseRow key={i.enrollmentId} item={i} tab={tab} onCertificate={setCertificateId} first={n === 0} />)}
                  </div>
                ))}
              </section>
            )
          })}
        </div>
      )}

      <CertificateModal certificateId={certificateId} onClose={() => setCertificateId(null)} />
    </div>
    </LucideProvider>
    </ConfigProvider>
  )
}

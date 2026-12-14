import { useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Button, ConfigProvider, Input, Pagination, Select, Tooltip } from 'antd'
import dayjs from 'dayjs'
import { ArrowRight, CalendarDays, CircleCheck, Clock, Languages, LucideProvider, MonitorPlay, Search, Star, UserRound, Users, X } from 'lucide-react'
import { getCourseSearchOptions, searchCourses } from '../../api/learning'
import type { CourseSearchItem, CourseSearchQuery, CourseSort } from '../../api/types'
import { useAuth } from '../../auth/AuthContext'
import { P } from '../../auth/privileges'
import { ListCard } from '../../components/ui/ListCard'
import { EmptyBlock, ErrorBlock, LoadingBlock } from '../../components/ui/State'
import { useQuery } from '../../hooks/useQuery'
import { useSearchText, useUrlFilters } from '../../hooks/useUrlFilters'
import { useContentTheme } from '../learning-management/content/contentTheme'
import '../learning-management/content/contentPage.css'
import { courseCoverUrl } from '../learning-management/content/courseCover'
import { courseOutlinePath } from './learningTabs'

/** Every filter, as it is kept in the URL (several values comma-separated); '' = not filtered. */
const FILTERS = {
  q: '', category: '', level: '', duration: '', deliveryMode: '', language: '', band: '', grade: '', availability: '', sort: 'title',
}
type FilterKey = keyof typeof FILTERS

export const SORT_CHOICES: { value: string; label: string; sort: CourseSort; order: 'asc' | 'desc' }[] = [
  { value: 'title', label: 'Title (A to Z)', sort: 'title', order: 'asc' },
  { value: 'title-desc', label: 'Title (Z to A)', sort: 'title', order: 'desc' },
  { value: 'newest', label: 'Newest First', sort: 'published', order: 'desc' },
  { value: 'oldest', label: 'Oldest First', sort: 'published', order: 'asc' },
  { value: 'rating', label: 'Highest Rated', sort: 'rating', order: 'desc' },
  { value: 'popular', label: 'Most Popular', sort: 'popularity', order: 'desc' },
]

/** Duration ranges; the API's bounds are inclusive and durations have at most two decimals, so they do not overlap. */
export const DURATION_CHOICES: { value: string; label: string; minHours?: number; maxHours?: number }[] = [
  { value: 'short', label: 'Up to 1 hour', maxHours: 1 },
  { value: 'medium', label: '1 to 3 hours', minHours: 1.01, maxHours: 3 },
  { value: 'long', label: '3 to 8 hours', minHours: 3.01, maxHours: 8 },
  { value: 'extended', label: 'More than 8 hours', minHours: 8.01 },
]

const AVAILABILITY_CHOICES = [
  { value: 'open', label: 'Open for Enrollment' },
  { value: 'closed', label: 'Closed for Enrollment' },
]

const PAGE_SIZE_CHOICES = [10, 20, 30]
const DEFAULT_PAGE_SIZE = 20

const listOf = (value: string) => (value ? value.split(',').filter(Boolean) : [])
const plural = (n: number, word: string) => `${n.toLocaleString()} ${word}${n === 1 ? '' : 's'}`
const day = (iso?: string | null) => (iso ? dayjs(iso).format('DD MMM YYYY') : '')

/** "45 min", "1.5 h", "12 h". */
export function hoursLabel(hours?: number | null): string {
  if (hours == null || hours <= 0) return ''
  return hours < 1 ? `${Math.round(hours * 60)} min` : `${Number(hours.toFixed(2))} h`
}

function Cover({ item }: { item: CourseSearchItem }) {
  const [failed, setFailed] = useState<string | null>(null)
  const src = courseCoverUrl({ coverImageUrl: item.coverImageUrl, category: item.category }, failed)
  return <img src={src} alt="" onError={() => setFailed(src)} />
}

function Rating({ item }: { item: CourseSearchItem }) {
  if (item.rating == null) return <span className="catalog-rating is-none">No ratings yet</span>
  const label = `Rated ${item.rating} out of 5 by ${plural(item.ratingCount, 'learner')}`
  return (
    <Tooltip title={label}>
      <span className="catalog-rating" aria-label={label}>
        <Star size={13} aria-hidden="true" className="catalog-star" />
        <strong>{item.rating.toFixed(1)}</strong>
        <span className="catalog-muted">({item.ratingCount})</span>
      </span>
    </Tooltip>
  )
}

function Tags({ label, values }: { label: string; values?: string[] }) {
  if (!values?.length) return null
  return (
    <div className="catalog-tags" aria-label={label}>
      <span className="catalog-tags-label">{label}</span>
      {values.map((v) => <span key={v} className="catalog-tag">{v}</span>)}
    </div>
  )
}

/** One state per card: being enrolled matters more to the learner than whether others can still join. */
function Status({ item }: { item: CourseSearchItem }) {
  if (item.myEnrollmentId != null) return <span className="catalog-status is-enrolled"><CircleCheck size={13} aria-hidden="true" />Enrolled</span>
  const closed = item.enrollmentOpen === false
  return <span className={`catalog-status ${closed ? 'is-closed' : 'is-open'}`}><span className="dot" />{closed ? 'Enrollment Closed' : 'Open for Enrollment'}</span>
}

function CatalogCard({ item }: { item: CourseSearchItem }) {
  const { has } = useAuth()
  const canOpen = item.myEnrollmentId != null && has(P.learningLaunch)
  return (
    <article className={`course-grid-card catalog-card h-100 d-flex flex-column${canOpen ? ' is-openable' : ''}`} data-testid="catalog-card" aria-label={item.name}>
      <div className="course-grid-cover">
        <Cover item={item} />
      </div>
      <div className="course-grid-body">
        <div className="catalog-card-head">
          <span className="course-grid-code">{item.code}</span>
          <Status item={item} />
        </div>
        <h3 className="course-grid-name" title={item.name}>{item.name}</h3>
        <div className="catalog-category">{item.category}{item.level && <span className="catalog-level">{item.level}</span>}</div>
        {item.description && <p className="catalog-desc" title={item.description}>{item.description}</p>}
        <div className="course-grid-facts catalog-facts">
          {hoursLabel(item.durationHours) && <span><Clock size={13} aria-hidden="true" />{hoursLabel(item.durationHours)}</span>}
          {item.deliveryMode && <span><MonitorPlay size={13} aria-hidden="true" />{item.deliveryMode}</span>}
          {item.language && <span><Languages size={13} aria-hidden="true" />{item.language}</span>}
          {item.instructorName && <span className="catalog-instructor"><UserRound size={13} aria-hidden="true" />{item.instructorName}</span>}
        </div>
        <Tags label="Bands" values={item.bands} />
        <Tags label="Grades" values={item.grades} />
        {!!item.keywords?.length && (
          <div className="catalog-keywords" aria-label="Keywords">{item.keywords.slice(0, 6).map((k) => <span key={k}>#{k}</span>)}</div>
        )}
        <div className="catalog-card-foot">
          <Rating item={item} />
          <span className="catalog-stat"><Users size={13} aria-hidden="true" />{plural(item.learnerCount, 'learner')}</span>
          {item.publishedAt && <span className="catalog-stat catalog-date" title="Published"><CalendarDays size={13} aria-hidden="true" />{day(item.publishedAt)}</span>}
        </div>
        {canOpen && (
          <Link to={courseOutlinePath(item.myEnrollmentId!)} className="catalog-open">Go to Course<ArrowRight size={15} aria-hidden="true" /></Link>
        )}
      </div>
    </article>
  )
}

/** The categories as one-click chips (several can be on at once; "All courses" turns them off). */
function CategoryChips({ value, options, onChange }: { value: string; options: string[]; onChange: (v: string) => void }) {
  const picked = listOf(value)
  const chip = (label: string, on: boolean, next: string[]) => (
    <button key={label} type="button" className={`catalog-chip${on ? ' is-active' : ''}`} aria-pressed={on} onClick={() => onChange(next.join(','))}>{label}</button>
  )
  return (
    <div className="catalog-chips" role="group" aria-label="Category">
      {chip('All courses', !picked.length, [])}
      {options.map((o) => chip(o, picked.includes(o), picked.includes(o) ? picked.filter((v) => v !== o) : [...picked, o]))}
    </div>
  )
}

/** A filter of several values (any of them matches), kept comma-separated in the URL. */
function MultiFilter({ label, value, options, onChange, empty }: { label: string; value: string; options: string[]; onChange: (v: string) => void; empty?: string }) {
  return (
    <Select
      mode="multiple"
      aria-label={label}
      placeholder={label}
      allowClear
      maxTagCount="responsive"
      className="catalog-filter"
      popupMatchSelectWidth={false}
      value={listOf(value)}
      options={options.map((o) => ({ value: o, label: o }))}
      notFoundContent={empty ?? 'Nothing to choose from'}
      onChange={(v: string[]) => onChange(v.join(','))}
    />
  )
}

/**
 * Course Catalog: search the organisation's published courses by title, code, description, instructor, keywords, band
 * and grade; filter by category (chips), difficulty, duration, delivery mode, language, band, grade and enrollment
 * availability; sort by title, publication date, rating or popularity. Every choice lives in the URL, so a search can be bookmarked or shared.
 */
export default function CourseCatalogPage() {
  const contentTheme = useContentTheme()
  const { values: f, set, page } = useUrlFilters(FILTERS)
  const [params] = useSearchParams()
  const requested = Number(params.get('pageSize'))
  const pageSize = PAGE_SIZE_CHOICES.includes(requested) ? requested : DEFAULT_PAGE_SIZE
  const [text, setText] = useSearchText(f.q, (q) => set({ q }))
  const top = useRef<HTMLDivElement>(null)

  const sortChoice = SORT_CHOICES.find((s) => s.value === f.sort) ?? SORT_CHOICES[0]
  const duration = DURATION_CHOICES.find((d) => d.value === f.duration)
  const query = useMemo<CourseSearchQuery>(() => ({
    q: f.q || undefined,
    category: f.category || undefined,
    level: f.level || undefined,
    deliveryMode: f.deliveryMode || undefined,
    language: f.language || undefined,
    minHours: duration?.minHours,
    maxHours: duration?.maxHours,
    band: f.band || undefined,
    grade: f.grade || undefined,
    availability: f.availability === 'open' || f.availability === 'closed' ? f.availability : undefined,
    sort: sortChoice.sort,
    order: sortChoice.order,
    page,
    pageSize,
  }), [f, duration, sortChoice, page, pageSize])
  const results = useQuery((signal) => searchCourses(query, signal), JSON.stringify(query))
  const options = useQuery(getCourseSearchOptions, 'course-search-options')
  const o = options.data

  const filtered = (Object.keys(FILTERS) as FilterKey[]).some((k) => k !== 'sort' && f[k] !== '')
  const clearAll = () => { setText(''); set({ q: '', category: '', level: '', duration: '', deliveryMode: '', language: '', band: '', grade: '', availability: '' }) }
  const data = results.data
  const changePage = (next: number, size: number) => {
    if (size !== pageSize) set({ pageSize: String(size) })
    else set({ page: String(next) })
    top.current?.scrollIntoView?.({ block: 'start', behavior: 'smooth' })
  }

  return (
    <ConfigProvider theme={contentTheme}>
    <LucideProvider strokeWidth={1.75}>
    <div className="lms-content-page course-catalog" ref={top}>
      <ListCard className="catalog-panel">
        <div className="pill-toolbar catalog-toolbar">
          <Input
            allowClear
            aria-label="Search Courses"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Search by title, code, instructor or keyword"
            prefix={<Search size={15} color="var(--shell-text-400)" aria-hidden="true" />}
            className="catalog-search"
          />
          <div className="catalog-filters" role="group" aria-label="Filters">
            <MultiFilter label="Difficulty Level" value={f.level} options={o?.levels ?? []} onChange={(v) => set({ level: v })} />
            <Select
              aria-label="Duration"
              placeholder="Duration"
              allowClear
              className="catalog-filter"
              popupMatchSelectWidth={false}
              value={duration?.value}
              options={DURATION_CHOICES.map(({ value, label }) => ({ value, label }))}
              onChange={(v?: string) => set({ duration: v ?? '' })}
            />
            <MultiFilter label="Delivery Mode" value={f.deliveryMode} options={o?.deliveryModes ?? []} onChange={(v) => set({ deliveryMode: v })} />
            <MultiFilter label="Language" value={f.language} options={o?.languages ?? []} onChange={(v) => set({ language: v })} empty="No course lists a language yet" />
            <MultiFilter label="Band" value={f.band} options={o?.bands ?? []} onChange={(v) => set({ band: v })} empty="No course lists a band yet" />
            <MultiFilter label="Grade" value={f.grade} options={o?.grades ?? []} onChange={(v) => set({ grade: v })} empty="No course lists a grade yet" />
            <Select
              aria-label="Enrollment"
              placeholder="Enrollment"
              allowClear
              className="catalog-filter"
              popupMatchSelectWidth={false}
              value={f.availability || undefined}
              options={AVAILABILITY_CHOICES}
              onChange={(v?: string) => set({ availability: v ?? '' })}
            />
            {filtered && <Button type="link" icon={<X size={14} />} onClick={clearAll}>Clear All</Button>}
          </div>
          <div className="catalog-sortby">
            <span className="catalog-muted small">Sort by</span>
            <Select
              aria-label="Sort By"
              className="catalog-sort"
              value={sortChoice.value}
              options={SORT_CHOICES.map(({ value, label }) => ({ value, label }))}
              onChange={(v: string) => set({ sort: v })}
            />
          </div>
        </div>
      </ListCard>

      <div className="catalog-bar">
        <CategoryChips value={f.category} options={o?.categories ?? []} onChange={(v) => set({ category: v })} />
        <div className="catalog-summary" aria-live="polite">
          {data && data.total > 0 && <><strong>{plural(data.total, 'course')}</strong>{f.q && <> for &ldquo;{f.q}&rdquo;</>}</>}
          {data && results.loading && <span className="catalog-muted ms-2">Updating…</span>}
        </div>
      </div>

      {!data && results.loading ? <LoadingBlock /> : !data && results.error ? <ErrorBlock error={results.error} onRetry={results.refetch} /> : data && (
        <>
          {data.total === 0 ? (
            filtered ? (
              <EmptyBlock text="No courses match your search. Try other words or fewer filters.">
                <Button onClick={clearAll}>Clear All Filters</Button>
              </EmptyBlock>
            ) : <EmptyBlock text="No courses have been published yet." />
          ) : (
            <>
              <div className="course-grid catalog-grid">
                {data.items.map((item) => <div key={item.id}><CatalogCard item={item} /></div>)}
              </div>
              {data.total > PAGE_SIZE_CHOICES[0] && (
                <div className="d-flex justify-content-end mt-4">
                  <Pagination
                    current={data.page}
                    pageSize={pageSize}
                    total={data.total}
                    showSizeChanger
                    pageSizeOptions={PAGE_SIZE_CHOICES}
                    showTotal={(total, [from, to]) => `${from}-${to} of ${total}`}
                    onChange={changePage}
                  />
                </div>
              )}
            </>
          )}
        </>
      )}
    </div>
    </LucideProvider>
    </ConfigProvider>
  )
}

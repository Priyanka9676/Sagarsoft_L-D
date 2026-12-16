import { useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Button, ConfigProvider, Input, Pagination } from 'antd'
import { Select } from '../../components/ui/Select'
import { Clock, LucideProvider, MonitorPlay, Search, X } from 'lucide-react'
import { getCourseSearchOptions, searchCourses } from '../../api/learning'
import type { CourseSearchItem, CourseSearchQuery, CourseSort } from '../../api/types'
import { useAuth } from '../../auth/AuthContext'
import { P } from '../../auth/privileges'
import { HoverPopup } from '../../components/ui/HoverPopup'
import { ListCard } from '../../components/ui/ListCard'
import { EmptyBlock, ErrorBlock, LoadingBlock } from '../../components/ui/State'
import { useQuery } from '../../hooks/useQuery'
import { useSearchText, useUrlFilters } from '../../hooks/useUrlFilters'
import { useContentTheme } from '../learning-management/content/contentTheme'
import '../learning-management/content/contentPage.css'
import { CatalogCourseDrawer } from './CatalogCourseDrawer'
import { CatalogHoverContent } from './CatalogHoverContent'
import { Cover, CourseActions, CourseState, Rating, hoursLabel, plural } from './catalogParts'

/** Every filter, as it is kept in the URL (several values comma-separated); '' = not filtered. */
const FILTERS = {
  q: '', category: '', level: '', deliveryMode: '', availability: '', sort: 'title',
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

const AVAILABILITY_CHOICES = [
  { value: 'open', label: 'Open for Enrollment' },
  { value: 'closed', label: 'Closed for Enrollment' },
]

const PAGE_SIZE_CHOICES = [10, 20, 30]
const DEFAULT_PAGE_SIZE = 20

const listOf = (value: string) => (value ? value.split(',').filter(Boolean) : [])

/** The popup's top line takes the colour of the category's cover (as the card's category name does). */
const CATEGORY_ACCENT: Record<string, string> = {
  Technical: 'var(--tone-0f766e)', Support: 'var(--shell-accent)', Management: 'var(--tone-7c3aed)',
}

function CatalogCard({ item, onChanged, onOpen }: { item: CourseSearchItem; onChanged: () => void; onOpen: (id: number) => void }) {
  const { has } = useAuth()
  // an enrolled course opens itself from anywhere on the card; any other opens its details
  const canOpen = item.myEnrollmentId != null && has(P.learningLaunch)
  const keywords = item.keywords?.slice(0, 4).map((k) => `#${k}`).join('  ')
  return (
    <HoverPopup anchorClassName="d-block h-100" width={340} rise={0} accent={CATEGORY_ACCENT[item.category]} content={() => <CatalogHoverContent item={item} />}>
    <article className={`course-grid-card catalog-card h-100 d-flex flex-column${canOpen ? ' is-openable' : ''}`} data-testid="catalog-card" data-category={item.category} aria-label={item.name}>
      <div className="course-grid-cover">
        <Cover item={item} />
        <CourseState item={item} />
      </div>
      <div className="course-grid-body">
        <div className="catalog-card-head">
          <div className="catalog-category"><span className="catalog-category-name">{item.category}</span>{item.level && <span className="catalog-level">{item.level}</span>}</div>
          <span className="catalog-code">{item.code}</span>
        </div>
        <h3 className="course-grid-name">
          {canOpen ? item.name : <button type="button" className="catalog-title-btn" aria-haspopup="dialog" onClick={() => onOpen(item.id)}>{item.name}</button>}
        </h3>
        {/* always two lines high, so the cards of a row read alike */}
        <p className={`catalog-desc${item.description ? '' : ' is-empty'}`}>{item.description || keywords || 'No description yet'}</p>
        <div className="catalog-card-foot">
          <Rating item={item} />
          <span className="catalog-card-facts">
            {hoursLabel(item.durationHours) && <span className="catalog-stat"><Clock size={13} aria-hidden="true" />{hoursLabel(item.durationHours)}</span>}
            {/* self-paced is the usual way, so only another one is worth a place on the card */}
            {item.deliveryMode && item.deliveryMode !== 'Self-paced' && <span className="catalog-stat"><MonitorPlay size={13} aria-hidden="true" />{item.deliveryMode}</span>}
          </span>
        </div>
        <div className="catalog-card-actions"><CourseActions item={item} onChanged={onChanged} /></div>
      </div>
    </article>
    </HoverPopup>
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
function MultiFilter({ label, hint, value, options, onChange }: { label: string; hint?: string; value: string; options: string[]; onChange: (v: string) => void }) {
  return (
    <Select
      mode="multiple"
      aria-label={label}
      placeholder={hint ?? label}
      allowClear
      maxTagCount="responsive"
      className="catalog-filter"
      popupMatchSelectWidth={false}
      value={listOf(value)}
      options={options.map((o) => ({ value: o, label: o }))}
      notFoundContent="Nothing to choose from"
      onChange={(v: string[]) => onChange(v.join(','))}
    />
  )
}

/**
 * Course Catalog: search the organisation's published courses by title, code, description, instructor and keywords;
 * filter by category (chips), difficulty, delivery mode and enrollment availability; sort by title, publication date, rating or popularity. Every choice lives in the URL, so a search can be bookmarked or shared.
 */
export default function CourseCatalogPage() {
  const contentTheme = useContentTheme()
  const { values: f, set, page } = useUrlFilters(FILTERS)
  const [params] = useSearchParams()
  const requested = Number(params.get('pageSize'))
  const pageSize = PAGE_SIZE_CHOICES.includes(requested) ? requested : DEFAULT_PAGE_SIZE
  const [text, setText] = useSearchText(f.q, (q) => set({ q }))
  const top = useRef<HTMLDivElement>(null)
  const [openId, setOpenId] = useState<number | null>(null)

  const sortChoice = SORT_CHOICES.find((s) => s.value === f.sort) ?? SORT_CHOICES[0]
  const query = useMemo<CourseSearchQuery>(() => ({
    q: f.q || undefined,
    category: f.category || undefined,
    level: f.level || undefined,
    deliveryMode: f.deliveryMode || undefined,
    availability: f.availability === 'open' || f.availability === 'closed' ? f.availability : undefined,
    sort: sortChoice.sort,
    order: sortChoice.order,
    page,
    pageSize,
  }), [f, sortChoice, page, pageSize])
  const results = useQuery((signal) => searchCourses(query, signal), JSON.stringify(query))
  const options = useQuery(getCourseSearchOptions, 'course-search-options')
  const o = options.data

  const filtered = (Object.keys(FILTERS) as FilterKey[]).some((k) => k !== 'sort' && f[k] !== '')
  const clearAll = () => { setText(''); set({ q: '', category: '', level: '', deliveryMode: '', availability: '' }) }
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
            <MultiFilter label="Difficulty Level" hint="Level" value={f.level} options={o?.levels ?? []} onChange={(v) => set({ level: v })} />
            <MultiFilter label="Delivery Mode" hint="Delivery" value={f.deliveryMode} options={o?.deliveryModes ?? []} onChange={(v) => set({ deliveryMode: v })} />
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
                {data.items.map((item) => <div key={item.id}><CatalogCard item={item} onChanged={results.refetch} onOpen={setOpenId} /></div>)}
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
      <CatalogCourseDrawer
        item={data?.items.find((i) => i.id === openId) ?? null}
        onClose={() => setOpenId(null)}
        onChanged={results.refetch}
        onKeyword={(k) => { setOpenId(null); setText(k); set({ q: k }) }}
      />
    </div>
    </LucideProvider>
    </ConfigProvider>
  )
}

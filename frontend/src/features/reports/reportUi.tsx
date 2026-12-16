import { Fragment, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Button, Tooltip } from 'antd'
import { Select } from '../../components/ui/Select'
import { ChevronLeft, ChevronRight, Download, FileSpreadsheet, Funnel } from 'lucide-react'
import type { Query } from '../../api/client'
import { exportReport, type ReportKey } from '../../api/reports'
import { useAuth } from '../../auth/AuthContext'
import { P } from '../../auth/privileges'
import { DateRangeFilter } from '../../components/ui/DateRangeFilter'
import { ListCard } from '../../components/ui/ListCard'
import { StatCard } from '../../components/ui/StatCard'
import { useNotify } from '../../hooks/useNotify'
import { PAGE_SIZES } from '../../hooks/useUrlFilters'
import dayjs from 'dayjs'

/**
 * Building blocks of the report pages, in the look of the platform's Audit Logs page (stat cards, then one card with the
 * toolbar and the table). Styles: styles/screens/reports.css, scoped by `.lms-report`.
 */

/** Wraps a report page: scopes the report styles. */
export function ReportPage({ children }: { children: ReactNode }) {
  return <div className="lms-report">{children}</div>
}

export type Tile = Parameters<typeof StatCard>[0] & { hint: string }

/** The platform's stat cards: icon on the left, then label, number and a note; `hint` keeps every card the same height.
 *  `cols`: the row's column classes, for a page whose tiles fit more to a row (four fit from 1200px). */
export function StatTiles({ tiles, cols }: { tiles: Tile[]; cols?: string }) {
  return (
    <div className={`row ${cols ?? `row-cols-1 row-cols-sm-2 row-cols-lg-3 row-cols-xxl-${tiles.length}`} g-3 mb-3`}>
      {tiles.map((t) => (
        <div className="col d-flex" key={t.label}>
          <StatCard {...t} />
        </div>
      ))}
    </div>
  )
}

/** The title bar of a part of a card: an icon tile, the title and an optional count. */
export function SectionHead({ icon, title, count }: { icon: ReactNode; title: ReactNode; count?: ReactNode }) {
  return (
    <div className="section-head">
      <span className="section-head-icon" aria-hidden="true">{icon}</span>
      <h6 className="section-head-title">
        {title}{' '}
        {count !== undefined && <span className="list-card-count">({count})</span>}
      </h6>
    </div>
  )
}

/** A titled card, for the pages that show several tables: the title bar, then its table or list edge to edge. */
export function SectionCard({ icon, title, count, className = '', children }: { icon: ReactNode; title: ReactNode; count?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <ListCard className={`audit-list ${className}`.trim()}>
      <SectionHead icon={icon} title={title} count={count} />
      {children}
    </ListCard>
  )
}

/** A row action that goes to another page: the table's small icon button with its tooltip, still a real link. */
export function RowLink({ to, title, ariaLabel, icon }: { to: string; title: string; ariaLabel: string; icon: ReactNode }) {
  return (
    <Tooltip title={title}>
      <Link className="tenant-action" aria-label={ariaLabel} to={to}>{icon}</Link>
    </Tooltip>
  )
}

/** A figure in a report table: a zero fades back so the real figures stand out; `tone` puts the figures that matter in the tables' dot pill. */
export function ReportCount({ value, tone }: { value: number; tone?: 'green' | 'amber' | 'red' }) {
  if (value && tone) return <span className={`tenant-status report-count is-${tone}`}><span className="dot" />{value}</span>
  return <span className={`report-count ${value ? 'tenant-muted' : 'is-zero'}`}>{value}</span>
}

/** The platform tables' usage bar: the figure over a thin bar. */
export function ProgressBar({ pct }: { pct: number }) {
  return (
    <div className="tenant-usage mx-auto">
      <span className="tenant-usage-pct">{pct}%</span>
      <div className="tenant-bar"><div className="tenant-bar-fill" style={{ width: `${pct}%` }} /></div>
    </div>
  )
}

/** A table column's `render` for a plain figure. */
export const countCell = (v: number) => <ReportCount value={v} />

/** Case-insensitive "any cell contains the term" test used by the in-page row search (as the source LMS's script). */
export const matches = (cells: (string | number | null | undefined)[], term: string) => {
  const q = term.trim().toLowerCase()
  return !q || cells.some((c) => String(c ?? '').toLowerCase().includes(q))
}

/** "Showing 1–10 of 57 items", rows-per-page select and the page buttons, as on the platform's tables. */
export function Pager({ page, pageSize, total, shown, onPage, onPageSize }: {
  page: number; pageSize: number; total: number; shown: number; onPage: (p: number) => void; onPageSize: (s: number) => void
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize))
  const from = (page - 1) * pageSize + 1
  // Every page when there are few; otherwise the first, the last and the ones around the current page.
  const numbers = [...Array(pages).keys()].map((i) => i + 1).filter((n) => pages <= 7 || n === 1 || n === pages || Math.abs(n - page) <= 1)
  return (
    <div className="pager">
      <div className="d-flex align-items-center gap-3 flex-wrap">
        <span className="pager-total">{total === 0 ? '0 items' : `Showing ${from}–${from + shown - 1} of ${total} ${total === 1 ? 'item' : 'items'}`}</span>
        <div className="d-flex align-items-center gap-2">
          <span className="form-label mb-0" style={{ color: 'var(--tb-sub)' }}>Rows per Page</span>
          <Select size="small" aria-label="Rows per Page" style={{ width: 76 }} value={pageSize} onChange={onPageSize}
            options={PAGE_SIZES.map((n) => ({ value: n, label: String(n) }))} />
        </div>
      </div>
      <div className="pager-controls">
        <button type="button" className="pager-btn" aria-label="Previous Page" disabled={page <= 1} onClick={() => onPage(page - 1)}><ChevronLeft size={16} /></button>
        {numbers.map((n, i) => (
          <Fragment key={n}>
            {i > 0 && n - numbers[i - 1] > 1 && <span className="pager-gap" aria-hidden="true">…</span>}
            {n === page
              ? <span className="pager-page" aria-current="page">{n}</span>
              : <button type="button" className="pager-btn pager-num" aria-label={`Page ${n}`} onClick={() => onPage(n)}>{n}</button>}
          </Fragment>
        ))}
        <button type="button" className="pager-btn" aria-label="Next Page" disabled={page >= pages} onClick={() => onPage(page + 1)}><ChevronRight size={16} /></button>
      </div>
    </div>
  )
}

/** A report's download button (CSV or Excel): busy while the file comes, a toast if it fails; hidden without report.export,
 *  unless `own` (a file of the user's own data, such as their training history, needs no report privilege). */
export function DownloadButton({ format, download, label, own = false }: { format: 'csv' | 'xlsx'; download: () => Promise<unknown>; label?: string; own?: boolean }) {
  const { has } = useAuth()
  const notify = useNotify()
  const [busy, setBusy] = useState(false)
  if (!own && !has(P.reportExport)) return null
  const Icon = format === 'xlsx' ? FileSpreadsheet : Download
  return (
    <Button
      icon={<Icon size={14} />}
      loading={busy}
      onClick={async () => {
        setBusy(true)
        try { await download() } catch (e) { notify.error(e) } finally { setBusy(false) }
      }}
    >
      {label ?? (format === 'xlsx' ? 'Export Excel' : 'Export CSV')}
    </Button>
  )
}

/** The single export button of a report (CSV or Excel, as in the source LMS); hidden without report.export. */
export function ExportButton({ report, format, filters }: { report: ReportKey; format: 'csv' | 'xlsx'; filters: Query }) {
  return <DownloadButton format={format} download={() => exportReport(report, format, filters)} />
}

/**
 * A draft copy of the applied filters: the fields edit the draft and the Filter button applies it to the URL, like
 * the source LMS's GET forms. The draft follows the URL (back / forward, Clear).
 */
export function useDraft<T extends Record<string, string>>(applied: T) {
  const signature = JSON.stringify(applied)
  const [draft, setDraft] = useState<T>(applied)
  const [seen, setSeen] = useState(signature)
  if (seen !== signature) { setSeen(signature); setDraft(applied) }
  return [draft, setDraft] as const
}

export const fmtDate = (iso?: string | null) => (iso ? dayjs(iso).format('DD MMM YYYY') : '-')

export type Period = { dateFrom: string; dateTo: string }

/** The date range of the group, category and participation reports: picked, then applied with the button. */
export function PeriodFilter({ applied, onApply, submitLabel = 'Filter', showReset = true }: { applied: Period; onApply: (p: Period) => void; submitLabel?: string; showReset?: boolean }) {
  const [draft, setDraft] = useDraft(applied)
  return (
    <>
      <DateRangeFilter dateFrom={draft.dateFrom} dateTo={draft.dateTo} onChange={setDraft} />
      <Button type="primary" icon={<Funnel size={14} />} onClick={() => onApply(draft)}>{submitLabel}</Button>
      {showReset && Boolean(applied.dateFrom || applied.dateTo) && <Button onClick={() => onApply({ dateFrom: '', dateTo: '' })}>Clear</Button>}
    </>
  )
}

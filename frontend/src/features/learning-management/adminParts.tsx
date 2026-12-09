import type { ReactNode } from 'react'
import { Segmented } from 'antd'
import { Button, Tooltip } from 'antd'
import { CheckCircle2, ChevronRight, Eye, Info, ShieldCheck, XCircle } from 'lucide-react'
import { Sk } from '../../components/ui/Skeleton'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** "2026-10-21" as "21 Oct 2026". */
export function formatDay(iso?: string | null): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? '')
  return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : (iso ?? '')
}

/** Days from start to end, both included ("21 Oct" to "28 Oct" is 8 days). */
export function daysBetween(start?: string | null, end?: string | null): number | null {
  if (!start || !end) return null
  const a = Date.parse(`${start.slice(0, 10)}T00:00:00Z`)
  const b = Date.parse(`${end.slice(0, 10)}T00:00:00Z`)
  return Number.isNaN(a) || Number.isNaN(b) ? null : Math.round((b - a) / 86_400_000) + 1
}

/** "21 Oct 2026 → 28 Oct 2026" with the length in days beneath it. */
export function ScheduleCell({ start, end }: { start: string; end: string }) {
  const days = daysBetween(start, end)
  return (
    <div className="admin-schedule">
      <div className="text-nowrap">{formatDay(start)} <span aria-hidden="true">→</span><span className="visually-hidden"> to </span> {formatDay(end)}</div>
      {days != null && <div className="admin-schedule-days">{days} day{days === 1 ? '' : 's'}</div>}
    </div>
  )
}

/** A date with the person beneath it ("21 Oct 2026" over "Rahul Sharma"); a dash while there is nothing yet. */
export function WhoWhen({ at, by }: { at?: string | null; by?: string | null }) {
  if (!at) return <span className="text-muted">—</span>
  return (
    <div className="admin-schedule">
      <div>{formatDay(at)}</div>
      {by && <div className="admin-schedule-days">{by}</div>}
    </div>
  )
}

export type PillTone = 'green' | 'blue' | 'amber' | 'red' | 'grey'

/** A status as a soft rounded pill with a dot. */
export const StatusPill = ({ tone, children }: { tone: PillTone; children: ReactNode }) => (
  <span className={`tenant-status is-${tone === 'grey' ? 'slate' : tone}`}><span className="dot" aria-hidden="true" />{children}</span>
)

/** The platform tables' usage bar, as in the Learning Progress Report: the figure (and an optional note) over a thin bar. */
export function UsageCell({ pct, note }: { pct: number; note?: string }) {
  const v = Math.min(100, Math.max(0, Math.round(pct)))
  return (
    <div className="tenant-usage mx-auto admin-usage">
      <div className="d-flex justify-content-between"><span className="tenant-usage-pct">{v}%</span>{note && <span className="tenant-usage-pct">{note}</span>}</div>
      <div className="tenant-bar"><div className="tenant-bar-fill" style={{ width: `${v}%` }} /></div>
    </div>
  )
}

/** A segmented filter whose items carry a count chip ("Pending 3"). */
export function CountSegmented<T extends string>({ value, onChange, options, label }: {
  value: T
  onChange: (v: T) => void
  /** `count` is null while it is still loading */
  options: { value: T; label: string; count: number | null }[]
  label: string
}) {
  return (
    <Segmented<T>
      className="pill-filters"
      aria-label={label}
      value={value}
      onChange={onChange}
      options={options.map((o) => ({ value: o.value, label: <span className="admin-seg">{o.label}<span className="admin-seg-count">{o.count ?? <Sk w={12} h={10} inline />}</span></span> }))}
    />
  )
}

/**
 * The strip above the Approvals list that points to Settings, as tall as the stat cards on the other tabs. It says what
 * the approval switch is set to when told (`approvalRequired`); without it (no settings read, e.g. no settings.manage)
 * it gives the wording that is true either way.
 */
export function ApprovalBanner({ approvalRequired, onOpenSettings }: { approvalRequired?: boolean; onOpenSettings?: () => void }) {
  const text = approvalRequired === true
    ? { title: 'Batch approval is on', body: 'New batches wait here until you approve them. Learners are enrolled only after approval.' }
    : approvalRequired === false
      ? { title: 'Batch approval is off', body: 'New batches are approved automatically. Turn it on in Settings to review each batch before learners are enrolled.' }
      : { title: 'Batch approval is set in Settings', body: 'Turn it on to review each batch before learners are enrolled, or off to approve new batches automatically.' }
  return (
    <div className="admin-banner" role="status">
      <span className="admin-banner-icon">{approvalRequired ? <ShieldCheck size={20} aria-hidden="true" /> : <Info size={20} aria-hidden="true" />}</span>
      <div className="admin-banner-text">
        <strong>{text.title}</strong>
        <span title={text.body}>{text.body}</span>
      </div>
      {onOpenSettings && <Button onClick={onOpenSettings}>Open Settings <ChevronRight size={14} aria-hidden="true" /></Button>}
    </div>
  )
}

type ActionKind = 'view' | 'approve' | 'reject'
// The same icons and tooltip words as the admin app's row actions (an eye, a tick-in-a-circle, a cross-in-a-circle).
const ACTION: Record<ActionKind, { icon: ReactNode; tip: string }> = {
  view: { icon: <Eye size={14} />, tip: 'View batch' },
  approve: { icon: <CheckCircle2 size={14} />, tip: 'Approve' },
  reject: { icon: <XCircle size={14} />, tip: 'Reject' },
}

/** Class that gives an LMS Admin tooltip the admin app's look (a solid purple bubble); see theme.scss. */
export const ADMIN_TIP = 'admin-tip'

/**
 * A small square icon button of a table row, with the admin app's tooltip. All three look the same (white, grey icon,
 * lavender on hover); `label` is what a screen reader hears ("Approve batch X"). A disabled button sits in a span so its
 * tooltip still shows.
 */
export function RowAction({ kind, label, onClick, disabled }: { kind: ActionKind; label: string; onClick: () => void; disabled?: boolean }) {
  const button = (
    <button type="button" className="tenant-action" aria-label={label} disabled={disabled} onClick={onClick}>
      {ACTION[kind].icon}
    </button>
  )
  return <Tooltip title={ACTION[kind].tip} rootClassName={ADMIN_TIP}>{disabled ? <span className="d-inline-flex">{button}</span> : button}</Tooltip>
}

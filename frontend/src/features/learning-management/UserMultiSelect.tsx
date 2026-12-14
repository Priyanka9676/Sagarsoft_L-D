import { Button, Input, Select, Tag } from 'antd'
import { Search } from 'lucide-react'
import type { LmsUser } from '../../api/types'
import { TenantRing } from '../../components/ui/TenantLoader'

/**
 * What the admin has chosen. Two modes:
 *  - explicit: `userIds` are the learners (default),
 *  - all: "select all eligible" for the current course/location/department, minus `excluded`.
 */
export interface Learners {
  all: boolean
  userIds: number[]
  excluded: number[]
}
export const EMPTY_LEARNERS: Learners = { all: false, userIds: [], excluded: [] }

/** How many learners the batch would get; `eligibleCount` is the server's count for the whole filter. */
export function learnerCount(v: Learners | undefined, eligibleCount: number | undefined): number {
  if (!v) return 0
  return v.all ? Math.max(0, (eligibleCount ?? 0) - v.excluded.length) : v.userIds.length
}

export function assignedLabel(u: Pick<LmsUser, 'assignedReason' | 'assignedBatchName'>): string {
  if (u.assignedReason === 'completed') return 'Already assigned (completed)'
  if (u.assignedReason === 'pending_batch') return `In pending batch: ${u.assignedBatchName ?? ''}`.trim()
  return 'Already assigned (enrolled)'
}

interface Props {
  value?: Learners
  onChange?: (v: Learners) => void
  /** rows of the current page (already filtered by the parent) */
  users: LmsUser[]
  /** every user seen so far, so selected tags keep their names while the filters change */
  known: Record<number, LmsUser>
  loading?: boolean
  disabled?: boolean
  assignedCount?: number
  /** text typed into the dropdown's own search field (the parent filters `users` with it) */
  search: string
  onSearchChange: (v: string) => void
  viewAssigned: boolean
  onViewAssignedChange: (v: boolean) => void
}

const label = (u: LmsUser) => `${u.name}${u.employeeCode ? ` (${u.employeeCode})` : ''}${u.department ? ` - ${u.department}` : ''}`

/**
 * Multi-select of tenant users for a batch. Filtering (course, location, department, search) is owned by the
 * parent; this component renders the rows, blocks already-assigned users and manages the selection modes.
 */
export function UserMultiSelect({
  value = EMPTY_LEARNERS, onChange, users, known, loading, disabled, assignedCount, search, onSearchChange, viewAssigned, onViewAssignedChange,
}: Props) {
  const rows = viewAssigned ? users.filter((u) => u.alreadyAssigned) : users
  const count = value.userIds.length

  const shownValue = value.userIds
  const pool = new Map<number, LmsUser>()
  for (const id of shownValue) if (known[id]) pool.set(id, known[id])
  for (const u of rows) pool.set(u.id, u)
  const options = [...pool.values()].map((u) => ({
    value: u.id,
    text: label(u),
    disabled: !!u.alreadyAssigned,
    label: (
      <span className="d-inline-flex align-items-center gap-2">
        <span>{label(u)}</span>
        {u.alreadyAssigned && <Tag color="orange" className="m-0">{assignedLabel(u)}</Tag>}
      </span>
    ),
  }))

  const onSelect = (ids: number[]) => onChange?.({ all: false, userIds: ids, excluded: [] })

  return (
    <div>
      <Select
        mode="multiple"
        aria-label="Select Users"
        style={{ width: '100%' }}
        placeholder={disabled ? 'Choose a course first' : 'Select learners'}
        filterOption={false}
        virtual={false}
        listHeight={240}
        classNames={{ popup: { root: 'learner-dropdown' } }}
        popupRender={(menu) => (
          <>
            <div className="learner-dropdown-search">
              <Input
                allowClear
                autoFocus
                aria-label="Search Learners"
                placeholder="Search by name or employee code"
                prefix={<Search size={14} aria-hidden="true" />}
                value={search}
                onChange={(ev) => onSearchChange(ev.target.value)}
                onKeyDown={(ev) => ev.stopPropagation()}
              />
            </div>
            {menu}
          </>
        )}
        loading={loading}
        suffixIcon={loading ? <TenantRing size={16} /> : undefined}
        disabled={disabled}
        value={shownValue}
        onChange={onSelect}
        options={options}
        optionLabelProp="text"
        maxTagCount="responsive"
        notFoundContent={loading ? <div className="learner-loading" role="status"><TenantRing size={22} /><span>Loading learners…</span></div> : viewAssigned ? 'No assigned users in this list' : 'No matching users'}
      />
      <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mt-2">
        <div className="d-flex flex-wrap align-items-center gap-2">
          <span className="batch-selected-pill">{count} selected</span>
        </div>
        <Button size="small" disabled={count === 0} onClick={() => onChange?.(EMPTY_LEARNERS)}>Clear</Button>
      </div>
      {!disabled && assignedCount != null && (
        <div className="mt-2 d-flex flex-wrap align-items-center gap-2" style={{ fontSize: 13, color: 'var(--shell-text-500)' }} aria-live="polite">
          <span>{count} will be added | {assignedCount} already assigned (skipped)</span>
          {assignedCount > 0 && (
            <Button type="link" size="small" className="p-0" onClick={() => onViewAssignedChange(!viewAssigned)}>
              {viewAssigned ? 'Show All Users' : 'View Assigned'}
            </Button>
          )}
        </div>
      )}
    </div>
  )
}

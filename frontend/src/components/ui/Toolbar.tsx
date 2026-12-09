import { useEffect, useState, type ReactNode } from 'react'
import { Button, Input, Segmented } from 'antd'
import { Plus, Search } from 'lucide-react'
import { useDebounced } from '../../hooks/useUrlFilters'

/** Search box that reports changes after a 300 ms pause (the previous request is cancelled by the caller's effect). */
export function SearchInput({ value, onChange, placeholder = 'Search', label = 'Search' }: { value: string; onChange: (v: string) => void; placeholder?: string; label?: string }) {
  const [text, setText] = useState(value)
  const debounced = useDebounced(text, 300)
  const [seen, setSeen] = useState(value)
  if (seen !== value) { setSeen(value); setText(value) } // follow external changes (URL back/forward, clear)
  useEffect(() => { if (debounced !== value) onChange(debounced) }, [debounced]) // eslint-disable-line
  return (
    <Input
      allowClear
      aria-label={label}
      style={{ width: 240 }}
      prefix={<Search size={14} />}
      placeholder={placeholder}
      value={text}
      onChange={(e) => setText(e.target.value)}
    />
  )
}

/**
 * The search + filter-pill + "New X" bar on top of a `<ListCard>` (the platform pages' toolbar). Filters and the
 * New button are optional; `children` sit between the filters and the right-hand actions (extra selects), `extra`
 * on the right before the New button.
 */
export function PillToolbar<F extends string>({
  query, onQueryChange, searchPlaceholder = 'Search...', searchLabel = 'Search', filters, activeFilter, onFilterChange, filterLabel = 'Filter',
  newLabel, onNew, newIcon, newDisabled, extra, children, filterClassName,
}: {
  /** Leave both out for a list the API cannot search: no search box is shown. */
  query?: string
  onQueryChange?: (v: string) => void
  searchPlaceholder?: string
  searchLabel?: string
  filters?: readonly F[]
  activeFilter?: F
  onFilterChange?: (f: F) => void
  filterLabel?: string
  filterClassName?: string
  newLabel?: string
  onNew?: () => void
  newIcon?: ReactNode
  newDisabled?: boolean
  extra?: ReactNode
  children?: ReactNode
}) {
  return (
    <div className="pill-toolbar">
      {onQueryChange && (
        <Input
          allowClear
          aria-label={searchLabel}
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          placeholder={searchPlaceholder}
          prefix={<Search size={14} color="var(--shell-text-400)" aria-hidden="true" />}
          style={{ width: 300 }}
        />
      )}
      {filters && filters.length > 0 && (
        <Segmented className={`pill-filters ${filterClassName ?? ''}`.trim()} aria-label={filterLabel} options={[...filters]} value={activeFilter} onChange={(v) => onFilterChange?.(v as F)} />
      )}
      {children}
      <div className="ms-auto d-flex align-items-center gap-2">
        {extra}
        {onNew && (
          <Button type="primary" icon={newIcon ?? <Plus size={14} />} onClick={onNew} disabled={newDisabled}>
            {newLabel}
          </Button>
        )}
      </div>
    </div>
  )
}

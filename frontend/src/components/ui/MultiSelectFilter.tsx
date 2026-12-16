import { useId, useRef, useState, type KeyboardEvent } from 'react'
import { Checkbox, Input, Popover } from 'antd'
import { ChevronDown, Search, X } from 'lucide-react'

export interface FilterOption {
  value: string
  label: string
  /** a second, quieter line: what tells two equal labels apart */
  hint?: string
}

/** Lists longer than this get a search box. */
const SEARCH_FROM = 7

interface Props {
  /** the filter's name: the caption above the box */
  label: string
  /** what the box reads while nothing is picked (= everything) */
  allLabel: string
  options: FilterOption[]
  value: string[]
  onChange: (value: string[]) => void
}

/**
 * A filter of several values (any of them matches). The box names what is picked (the first, then "+N"); the panel
 * under it has a search, tick boxes, Select All and Clear. Nothing picked means no filtering.
 */
export function MultiSelectFilter({ label, allLabel, options, value, onChange }: Props) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const trigger = useRef<HTMLButtonElement>(null)
  const id = useId()

  const picked = new Set(value)
  const q = search.trim().toLowerCase()
  const shown = q ? options.filter((o) => `${o.label} ${o.hint ?? ''}`.toLowerCase().includes(q)) : options
  const first = options.find((o) => o.value === value[0])?.label
  // before the options arrive (a filtered link just opened) there are no names yet, only the count
  const text = !value.length ? allLabel : first ?? `${value.length} selected`
  const more = first ? value.length - 1 : 0

  const change = (next: Set<string>) => onChange([...next])
  const toggle = (v: string) => {
    const next = new Set(picked)
    if (!next.delete(v)) next.add(v)
    change(next)
  }
  const openChange = (next: boolean) => { setOpen(next); if (!next) setSearch('') }
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && open) { e.preventDefault(); openChange(false); trigger.current?.focus() }
    // Enter in the search box must not send the page's filter form
    if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') e.preventDefault()
  }

  const panel = (
    <div className="msf-panel" id={id} role="group" aria-label={`${label} choices`} onKeyDown={onKeyDown}>
      {options.length >= SEARCH_FROM && (
        <Input
          autoFocus
          allowClear
          prefix={<Search size={14} aria-hidden="true" />}
          placeholder={`Search ${label.toLowerCase()}`}
          aria-label={`Search ${label}`}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      )}
      <div className="msf-actions">
        <button type="button" disabled={shown.every((o) => picked.has(o.value))} onClick={() => change(new Set([...value, ...shown.map((o) => o.value)]))}>
          Select All
        </button>
        <span className="msf-count">{value.length ? `${value.length} selected` : 'Showing all'}</span>
        <button type="button" disabled={!value.length} onClick={() => onChange([])}>Clear</button>
      </div>
      <ul className="msf-list">
        {shown.map((o) => (
          <li key={o.value}>
            <Checkbox checked={picked.has(o.value)} onChange={() => toggle(o.value)}>
              <span className="msf-option">{o.label}</span>
              {o.hint && <span className="msf-hint">{o.hint}</span>}
            </Checkbox>
          </li>
        ))}
        {!shown.length && <li className="msf-empty">{options.length ? 'No matches' : 'Nothing to choose from'}</li>}
      </ul>
    </div>
  )

  return (
    <div className="msf">
      <span className="msf-label" aria-hidden="true">{label}</span>
      <Popover
        open={open}
        onOpenChange={openChange}
        trigger="click"
        placement="bottomLeft"
        arrow={false}
        destroyOnHidden
        content={panel}
      >
        <div className={`msf-box${value.length ? ' has-value' : ''}${open ? ' is-open' : ''}`}>
          <button
            type="button"
            ref={trigger}
            className="msf-trigger"
            aria-label={label}
            aria-expanded={open}
            aria-controls={open ? id : undefined}
            onKeyDown={onKeyDown}
          >
            <span className="msf-text">{text}</span>
            {more > 0 && <span className="msf-more">+{more}</span>}
          </button>
          {value.length > 0 ? (
            <button type="button" className="msf-clear" aria-label={`Clear ${label}`} onClick={(e) => { e.stopPropagation(); onChange([]) }}>
              <X size={13} aria-hidden="true" />
            </button>
          ) : (
            <ChevronDown size={14} className="msf-arrow" aria-hidden="true" />
          )}
        </div>
      </Popover>
    </div>
  )
}

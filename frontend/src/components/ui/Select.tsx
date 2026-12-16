import { useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react'
import { Input, Select as AntSelect, type InputRef, type SelectProps } from 'antd'
import type { BaseOptionType, DefaultOptionType } from 'antd/es/select'
import { Search } from 'lucide-react'

/** Lists this long get a search box (the report filters' rule, MultiSelectFilter). */
const SEARCH_FROM = 7
/** Keys the search box hands on to the list; every other key only edits the search text. */
const LIST_KEYS = ['ArrowUp', 'ArrowDown', 'Enter', 'Escape', 'Tab']

export type AppSelectProps<V> = Omit<SelectProps<V, BaseOptionType>, 'showSearch'> & {
  /** ask for a search box even on a short list */
  showSearch?: boolean
  /** a search held by the parent, which filters `options` itself */
  search?: { value: string; onChange: (v: string) => void; placeholder?: string; label?: string }
}

/** What an option is searched by: its plain `text` when the label is not a string. */
const textOf = (o: DefaultOptionType) =>
  String(typeof o.label === 'string' ? o.label : (o.text ?? o.value ?? ''))

function matching(options: DefaultOptionType[], q: string): DefaultOptionType[] {
  return options.flatMap((o) => {
    if (!o.options) return textOf(o).toLowerCase().includes(q) ? [o] : []
    const inside = matching(o.options, q)
    return inside.length ? [{ ...o, options: inside }] : []
  })
}

const flat = (options: DefaultOptionType[]): DefaultOptionType[] => options.flatMap((o) => (o.options ? flat(o.options) : [o]))

/** Keeps the focus in the search box while a button of the panel is clicked. */
const keepFocus = (e: MouseEvent) => e.preventDefault()

/**
 * The app's one dropdown, in the look of the Learning Progress Report's filters: the box names what is picked (the
 * first, then "+N"); the panel under it has a search, and for several values tick boxes, Select All and Clear.
 * Same props as antd's Select. `mode="tags"` (free text) stays antd's own.
 */
export function Select<V = any>({ // eslint-disable-line @typescript-eslint/no-explicit-any
  mode, options, showSearch, search, popupRender, classNames, onOpenChange, onChange, value, maxCount, allowClear, notFoundContent, ...rest
}: AppSelectProps<V>) {
  const [typed, setTyped] = useState('')
  const input = useRef<InputRef>(null)

  if (mode === 'tags') {
    return (
      <AntSelect<V, BaseOptionType> mode={mode} options={options} popupRender={popupRender} classNames={classNames} onOpenChange={onOpenChange}
        onChange={onChange} value={value} maxCount={maxCount} allowClear={allowClear} notFoundContent={notFoundContent} {...rest} />
    )
  }

  const multiple = mode === 'multiple'
  const all = (options ?? []) as DefaultOptionType[]
  const searchable = !!search || !!showSearch || flat(all).length >= SEARCH_FROM
  const text = search ? search.value : typed
  const setText = search ? search.onChange : setTyped
  const q = typed.trim().toLowerCase()
  const shown = !search && q ? matching(all, q) : all

  const picked = (multiple && Array.isArray(value) ? value : []) as (string | number)[]
  const pickable = flat(shown).filter((o) => !o.disabled && !picked.includes(o.value as string | number))
  const change = (next: (string | number)[]) =>
    onChange?.(next as V, flat(all).filter((o) => next.includes(o.value as string | number)))

  const openChange = (open: boolean) => {
    if (open) setTimeout(() => input.current?.focus({ preventScroll: true }), 0)
    else setTyped('')
    onOpenChange?.(open)
  }
  const onKeyDown = (e: KeyboardEvent) => { if (!LIST_KEYS.includes(e.key)) e.stopPropagation() }

  const panel = (menu: React.ReactElement): ReactNode => (
    <>
      {searchable && (
        <div className="app-select-search">
          <Input
            ref={input}
            allowClear
            prefix={<Search size={14} aria-hidden="true" />}
            placeholder={search?.placeholder ?? 'Search'}
            aria-label={search?.label ?? `Search ${rest['aria-label'] ?? 'options'}`}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={onKeyDown}
          />
        </div>
      )}
      {multiple && (
        <div className="app-select-actions" onMouseDown={keepFocus}>
          <button
            type="button"
            disabled={!pickable.length || (maxCount != null && picked.length >= maxCount)}
            onClick={() => change([...picked, ...pickable.map((o) => o.value as string | number)].slice(0, maxCount))}
          >
            Select All
          </button>
          <span className="app-select-count">{picked.length ? `${picked.length} selected` : 'None selected'}</span>
          <button type="button" disabled={!picked.length} onClick={() => change([])}>Clear</button>
        </div>
      )}
      {popupRender ? popupRender(menu) : menu}
    </>
  )

  const popupClass = ['app-select-popup', multiple && 'is-multi', (multiple || searchable) && 'is-wide'].filter(Boolean).join(' ')

  return (
    <AntSelect<V, BaseOptionType>
      {...rest}
      {...(multiple && {
        mode: 'multiple' as const,
        maxCount,
        // one line however many are picked: the first name, then "+N"
        maxTagCount: 0,
        maxTagPlaceholder: (omitted: { label?: ReactNode; value?: unknown }[]) => (
          <span className="app-select-value">
            <span className="app-select-first">{omitted[0]?.label ?? String(omitted[0]?.value ?? '')}</span>
            {omitted.length > 1 && <span className="app-select-more">+{omitted.length - 1}</span>}
          </span>
        ),
      })}
      showSearch={false}
      allowClear={allowClear ?? multiple}
      className={['app-select', multiple && 'is-multi', rest.className].filter(Boolean).join(' ')}
      classNames={{ ...(classNames as object), popup: { root: popupClass } }}
      options={shown}
      value={value}
      onChange={onChange}
      onOpenChange={openChange}
      popupRender={panel}
      notFoundContent={q && !shown.length ? <div className="app-select-empty">No matches</div> : notFoundContent}
    />
  )
}

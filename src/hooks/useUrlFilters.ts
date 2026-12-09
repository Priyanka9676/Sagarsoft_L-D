import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'

export const PAGE_SIZES = [5, 10, 15, 20, 25, 30]

/** Debounce a value (default 300 ms) - used for search inputs. */
export function useDebounced<T>(value: T, delay = 300): T {
  const [v, setV] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setV(value), delay)
    return () => clearTimeout(t)
  }, [value, delay])
  return v
}

/** The text of a search box bound to a filter: reports it after a pause, and follows the filter (URL back / forward). */
export function useSearchText(value: string, onCommit: (text: string) => void) {
  const [text, setText] = useState(value)
  const debounced = useDebounced(text.trim())
  const [seen, setSeen] = useState(value)
  if (seen !== value) { setSeen(value); setText(value) }
  useEffect(() => { if (debounced !== value) onCommit(debounced) }, [debounced]) // eslint-disable-line
  return [text, setText] as const
}

/**
 * Filters live in the URL query string. `defaults` lists every known filter key with its default
 * (omitted from the URL while equal to the default). Changing any filter except `page` resets to page 1.
 */
export function useUrlFilters<K extends string>(defaults: Record<K, string>) {
  const [params, setParams] = useSearchParams()
  const keys = Object.keys(defaults) as K[]
  const values = useMemo(() => {
    const out = {} as Record<K, string>
    for (const k of keys) out[k] = params.get(k) ?? defaults[k]
    return out
    // eslint-disable-next-line
  }, [params])

  const set = useCallback(
    (patch: Partial<Record<K | 'page' | 'pageSize', string>>) => {
      setParams((prev) => {
        const next = new URLSearchParams(prev)
        for (const [k, v] of Object.entries(patch) as [string, string | undefined][]) {
          if (v === undefined || v === '' || v === (defaults as Record<string, string>)[k]) next.delete(k)
          else next.set(k, v)
        }
        if (!('page' in patch)) next.delete('page')
        return next
      }, { replace: true })
    },
    // eslint-disable-next-line
    [setParams],
  )

  const page = Math.max(1, Number(params.get('page')) || 1)
  const requested = Number(params.get('pageSize'))
  const pageSize = PAGE_SIZES.includes(requested) ? requested : 15
  return { values, set, page, pageSize }
}

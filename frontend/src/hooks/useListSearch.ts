import { useMemo, useState } from 'react'

export interface ListSearchOptions<T, F extends string> {
  /** the texts of a row the search box looks in */
  searchIn: (row: T) => (string | null | undefined)[]
  /** the filter chosen at first (e.g. 'All') */
  initialFilter: F
  /** whether a row passes the chosen filter; leave out when there is no filter */
  matchesFilter?: (row: T, filter: F) => boolean
}

/**
 * Search box + one filter over a list already loaded in the browser. Case-insensitive, ignores surrounding spaces.
 *
 *   const list = useListSearch(rows, { searchIn: (r) => [r.name, r.code], initialFilter: 'All',
 *                                      matchesFilter: (r, f) => f === 'All' || r.type === f })
 *   <PillToolbar query={list.query} onQueryChange={list.setQuery} ... />  <Table dataSource={list.visible} />
 */
export function useListSearch<T, F extends string>(rows: readonly T[] | undefined, options: ListSearchOptions<T, F>) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<F>(options.initialFilter)
  const { searchIn, matchesFilter } = options

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    return (rows ?? []).filter(
      (row) =>
        (!matchesFilter || matchesFilter(row, filter)) &&
        (!q || searchIn(row).some((text) => (text ?? '').toLowerCase().includes(q))),
    )
    // searchIn / matchesFilter are usually inline arrows: the list is recomputed on rows / query / filter only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, query, filter])

  return { query, setQuery, filter, setFilter, visible }
}

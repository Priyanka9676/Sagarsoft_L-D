import { employeeHistory, employeeHistoryFilters, exportEmployeeHistory } from '../../../../api/reports'
import { useQuery } from '../../../../hooks/useQuery'
import { useUrlFilters } from '../../../../hooks/useUrlFilters'
import { useDraft } from '../../reportUi'
import { EMPTY_FILTERS, NO_OPTIONS, type HistoryFilterValues } from '../types'

/**
 * The employee list: its filters live in the URL (so a link or Back shows the same list), the fields edit a draft
 * that the Filter button applies, and the export uses exactly the applied filters.
 */
export function useEmployeeHistory() {
  const { values, set, page, pageSize } = useUrlFilters<keyof HistoryFilterValues>(EMPTY_FILTERS)
  const query = { ...values, page, pageSize }
  const list = useQuery((signal) => employeeHistory(query, signal), `employee-history:${JSON.stringify(query)}`)
  const options = useQuery(employeeHistoryFilters, 'employee-history-filters').data ?? NO_OPTIONS
  const [draft, setDraft] = useDraft<HistoryFilterValues>(values)

  return {
    ...list,
    applied: values,
    draft,
    setDraft,
    options,
    page,
    pageSize,
    anyFilter: Boolean(values.q || values.location || values.department || values.state !== 'all' || values.dateFrom || values.dateTo),
    apply: () => set(draft),
    // clears what was typed and not applied too: the draft only follows the URL when the URL changes
    reset: () => { setDraft(EMPTY_FILTERS); set(EMPTY_FILTERS) },
    setPage: (p: number) => set({ page: String(p) }),
    setPageSize: (s: number) => set({ pageSize: String(s) }),
    download: () => exportEmployeeHistory('xlsx', values),
  }
}

import { listCategories } from '../../../../api/platform'
import { useListSearch } from '../../../../hooks/useListSearch'
import { useQuery } from '../../../../hooks/useQuery'
import type { CategoryFilter } from '../types'

/** The categories, with the search box and the type filter applied in the browser. */
export function useCourseCategories() {
  const query = useQuery(listCategories, 'course-categories')
  const list = useListSearch<NonNullable<typeof query.data>[number], CategoryFilter>(query.data, {
    searchIn: (c) => [c.name, c.code],
    initialFilter: 'All',
    matchesFilter: (c, filter) => filter === 'All' || c.type === filter,
  })
  return { ...query, ...list }
}

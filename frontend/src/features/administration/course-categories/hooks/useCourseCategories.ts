import { listCategories } from '../../../../api/platform'
import { useListSearch } from '../../../../hooks/useListSearch'
import { useQuery } from '../../../../hooks/useQuery'

/** The categories, with the search box applied in the browser. */
export function useCourseCategories() {
  const query = useQuery(listCategories, 'course-categories')
  const list = useListSearch<NonNullable<typeof query.data>[number], 'All'>(query.data, {
    searchIn: (c) => [c.name, c.description],
    initialFilter: 'All',
  })
  return { ...query, ...list }
}

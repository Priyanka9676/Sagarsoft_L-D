import { listMasters, type CourseMaster, type MasterKind } from '../../../../api/platform'
import { useListSearch } from '../../../../hooks/useListSearch'
import { useQuery } from '../../../../hooks/useQuery'

/** The grades or bands, with the search box applied in the browser. */
export function useCourseMasters(kind: MasterKind) {
  const query = useQuery((signal) => listMasters(kind, signal), `course-masters-${kind}`)
  const list = useListSearch<CourseMaster, 'All'>(query.data, { searchIn: (r) => [r.name], initialFilter: 'All' })
  return { ...query, ...list }
}

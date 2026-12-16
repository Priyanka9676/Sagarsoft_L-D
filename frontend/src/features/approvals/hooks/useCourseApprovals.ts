import { listCourseApprovals } from '../../../api/learning'
import { useQuery } from '../../../hooks/useQuery'
import { useUrlFilters } from '../../../hooks/useUrlFilters'

/** The Approvals list, filtered and paged from the address bar. */
export function useCourseApprovals() {
  const { values, set, page, pageSize } = useUrlFilters({ status: '' })
  const query = { status: values.status, page, pageSize }
  const { data, loading, error, refetch } = useQuery((signal) => listCourseApprovals(query, signal), `course-approvals:${JSON.stringify(query)}`)
  return { data, loading, error, refetch, status: values.status, set, page, pageSize }
}
